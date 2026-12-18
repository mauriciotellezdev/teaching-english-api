import { json, badRequest, notFound } from '../lib/response';
import type { Env } from '../types';
import type { AuthedInstructor, AuthedStudent } from '../lib/auth';
import type { Params } from '../lib/router';

type SessionBody = {
	classId?: number;
	lessonId?: number;
	studentIds?: number[];
	status?: 'active' | 'ended';
	currentReaderId?: number | null;
};

const SESSION_QUERY = `
	SELECT s.id, s.token, s.status, s.current_reader_id, s.started_at, s.ended_at, s.completed_at,
		c.id AS class_id, c.name AS class_name,
		l.id AS lesson_id, l.title AS lesson_title, l.reading_passage,
		l.vocabulary, l.pronunciation, l.etymology, l.grammar, l.comprehension
	FROM sessions s
	JOIN classes c ON c.id = s.class_id
	LEFT JOIN lessons l ON l.id = s.lesson_id
`;

function formatContent(value: string | null): unknown[] {
	if (!value) return [];
	try {
		const decoded: unknown = JSON.parse(value);
		return Array.isArray(decoded) ? decoded : [];
	} catch {
		return [];
	}
}

function formatSessionLesson(row: {
	lesson_id: number | null;
	lesson_title: string | null;
	reading_passage: string | null;
	vocabulary: string | null;
	pronunciation: string | null;
	etymology: string | null;
	grammar: string | null;
	comprehension: string | null;
}) {
	if (!row.lesson_id) return null;
	return {
		id: row.lesson_id,
		title: row.lesson_title,
		readingPassage: row.reading_passage,
		vocabulary: formatContent(row.vocabulary),
		pronunciation: formatContent(row.pronunciation),
		etymology: formatContent(row.etymology),
		grammar: formatContent(row.grammar),
		comprehension: formatContent(row.comprehension),
	};
}

async function roster(env: Env, sessionId: number) {
	const { results } = await env.DB.prepare(
		`SELECT sp.student_id, sp.attendance, sp.is_connected, s.first_name, l.code AS level_code, l.label AS level_label
		 FROM session_participants sp
		 JOIN students s ON s.id = sp.student_id
		 JOIN levels l ON l.id = s.level_id
		 WHERE sp.session_id = ?
		 ORDER BY sp.attendance DESC, s.first_name COLLATE NOCASE`
	)
		.bind(sessionId)
		.all<{
			student_id: number;
			attendance: 'present' | 'absent';
			is_connected: number;
			first_name: string;
			level_code: string;
			level_label: string;
		}>();
	return results.map((row) => ({
		studentId: row.student_id,
		firstName: row.first_name,
		level: { code: row.level_code, label: row.level_label },
		attendance: row.attendance,
		isConnected: row.is_connected === 1,
	}));
}

function presentLevelWarning(
	participants: Array<{ studentId: number; firstName: string; level: { code: string } }>
) {
	const levelNumbers = participants.map((student) => Number(student.level.code));
	return levelNumbers.length > 1 && Math.max(...levelNumbers) - Math.min(...levelNumbers) > 1;
}

export async function createSession(
	req: Request,
	env: Env,
	_params: Params,
	user: AuthedInstructor
): Promise<Response> {
	const body = (await req.json().catch(() => null)) as SessionBody | null;
	if (!body || !Number.isInteger(body.classId) || !body.classId) return badRequest('classId is required');
	if (!Number.isInteger(body.lessonId) || !body.lessonId) return badRequest('lessonId is required');
	if (!Array.isArray(body.studentIds) || body.studentIds.length === 0) {
		return badRequest('Select at least one present student');
	}
	if (body.studentIds.some((id) => !Number.isInteger(id) || id < 1)) {
		return badRequest('studentIds must contain valid student IDs');
	}
	const selected = new Set(body.studentIds);
	if (selected.size !== body.studentIds.length) return badRequest('studentIds cannot contain duplicates');

	const classRow = await env.DB.prepare(
		'SELECT id FROM classes WHERE id = ? AND instructor_id = ? AND is_active = 1'
	)
		.bind(body.classId, user.id)
		.first();
	if (!classRow) return notFound();

	const lesson = await env.DB.prepare(
		'SELECT id FROM lessons WHERE id = ? AND is_published = 1'
	)
		.bind(body.lessonId)
		.first();
	if (!lesson) return badRequest('Choose a published lesson');

	const { results: members } = await env.DB.prepare(
		`SELECT s.id, s.first_name, l.code AS level_code
		 FROM class_memberships cm
		 JOIN students s ON s.id = cm.student_id
		 JOIN levels l ON l.id = s.level_id
		 WHERE cm.class_id = ? AND s.is_active = 1`
	)
		.bind(body.classId)
		.all<{ id: number; first_name: string; level_code: string }>();
	const memberIds = new Set(members.map((member) => member.id));
	if (body.studentIds.some((id) => !memberIds.has(id))) {
		return badRequest('Every selected student must be an active member of this class');
	}

	const presentStudents = members
		.filter((member) => selected.has(member.id))
		.map((member) => ({
			studentId: member.id,
			firstName: member.first_name,
			level: { code: member.level_code },
		}));
	const currentReaderId = presentStudents[0]?.studentId ?? null;
	const token = crypto.randomUUID();
	const inserted = await env.DB.prepare(
		`INSERT INTO sessions (token, class_id, instructor_id, lesson_id, current_reader_id, status)
		 VALUES (?, ?, ?, ?, ?, 'preparing')`
	)
		.bind(token, body.classId, user.id, body.lessonId, currentReaderId)
		.run();
	const sessionId = Number(inserted.meta.last_row_id);

	if (members.length > 0) {
		await env.DB.batch(members.map((member) => env.DB.prepare(
			`INSERT INTO session_participants (session_id, student_id, attendance)
			 VALUES (?, ?, ?)`
		)
			.bind(sessionId, member.id, selected.has(member.id) ? 'present' : 'absent')));
	}

	return json({
		token,
		levelWarning: presentLevelWarning(presentStudents),
		presentCount: presentStudents.length,
	}, 201);
}

export async function getInstructorSession(
	_req: Request,
	env: Env,
	params: Params,
	user: AuthedInstructor
): Promise<Response> {
	const row = await env.DB.prepare(SESSION_QUERY + ' WHERE s.token = ? AND s.instructor_id = ?')
		.bind(params.token, user.id)
		.first<{
			id: number;
			token: string;
			status: 'preparing' | 'active' | 'ended';
			current_reader_id: number | null;
			started_at: string | null;
			ended_at: string | null;
			completed_at: string | null;
			class_id: number;
			class_name: string;
			lesson_id: number | null;
			lesson_title: string | null;
			reading_passage: string | null;
			vocabulary: string | null;
			pronunciation: string | null;
			etymology: string | null;
			grammar: string | null;
			comprehension: string | null;
		}>();
	if (!row) return notFound();
	return json({ session: {
		token: row.token,
		status: row.status,
		class: { id: row.class_id, name: row.class_name },
		lesson: formatSessionLesson(row),
		currentReaderId: row.current_reader_id,
		startedAt: row.started_at,
		endedAt: row.ended_at,
		completedAt: row.completed_at,
		isCompleted: row.completed_at !== null,
		participants: await roster(env, row.id),
	} });
}

export async function updateSession(
	req: Request,
	env: Env,
	params: Params,
	user: AuthedInstructor
): Promise<Response> {
	const body = (await req.json().catch(() => null)) as SessionBody | null;
	if (!body) return badRequest('Invalid JSON');
	const session = await env.DB.prepare(
		`SELECT id, status, current_reader_id, completed_at FROM sessions WHERE token = ? AND instructor_id = ?`
	)
		.bind(params.token, user.id)
		.first<{ id: number; status: 'preparing' | 'active' | 'ended'; current_reader_id: number | null; completed_at: string | null }>();
	if (!session) return notFound();
	if (session.status === 'ended') return badRequest('This session has ended');

	const assignments: string[] = [];
	const bindings: Array<string | number | null> = [];
	if ('currentReaderId' in body) {
		const readerId = body.currentReaderId;
		if (readerId !== null && (!Number.isInteger(readerId) || !readerId)) return badRequest('Invalid currentReaderId');
		if (readerId !== null) {
			const participant = await env.DB.prepare(
				`SELECT id FROM session_participants WHERE session_id = ? AND student_id = ? AND attendance = 'present'`
			)
				.bind(session.id, readerId)
				.first();
			if (!participant) return badRequest('The current reader must be marked present');
		}
		assignments.push('current_reader_id = ?');
		bindings.push(readerId);
	}
	if ('lessonId' in body) {
		if (session.completed_at) return badRequest('A completed session lesson cannot be changed');
		if (!Number.isInteger(body.lessonId) || !body.lessonId) return badRequest('Invalid lessonId');
		const lesson = await env.DB.prepare('SELECT id FROM lessons WHERE id = ? AND is_published = 1')
			.bind(body.lessonId)
			.first();
		if (!lesson) return badRequest('Choose a published lesson');
		assignments.push('lesson_id = ?');
		bindings.push(body.lessonId);
	}
	if ('status' in body) {
		if (body.status !== 'active' && body.status !== 'ended') return badRequest('Invalid session status');
		if (body.status === 'active') {
			const readerId = 'currentReaderId' in body ? body.currentReaderId : session.current_reader_id;
			if (!readerId) return badRequest('Choose a present reader before starting');
			assignments.push("status = 'active'", "started_at = COALESCE(started_at, datetime('now'))");
		} else {
			assignments.push("status = 'ended'", "ended_at = datetime('now')");
		}
	}
	if (assignments.length === 0) return badRequest('No session fields provided');
	assignments.push("updated_at = datetime('now')");
	bindings.push(session.id);
	await env.DB.prepare(`UPDATE sessions SET ${assignments.join(', ')} WHERE id = ?`)
		.bind(...bindings)
		.run();
	if (body.status === 'ended') {
		await env.DB.prepare(
			`UPDATE session_participants SET is_connected = 0, disconnected_at = datetime('now')
			 WHERE session_id = ? AND is_connected = 1`
		)
			.bind(session.id)
			.run();
	}
	return json({ updated: true });
}

export async function completeSessionLesson(
	_req: Request,
	env: Env,
	params: Params,
	user: AuthedInstructor
): Promise<Response> {
	const session = await env.DB.prepare(
		`SELECT id, class_id, lesson_id, status, completed_at FROM sessions
		 WHERE token = ? AND instructor_id = ?`
	)
		.bind(params.token, user.id)
		.first<{
			id: number;
			class_id: number;
			lesson_id: number | null;
			status: 'preparing' | 'active' | 'ended';
			completed_at: string | null;
		}>();
	if (!session) return notFound();
	if (session.status !== 'active') return badRequest('Start the session before completing its lesson');
	if (!session.lesson_id) return badRequest('Choose a lesson before completing the session');
	if (session.completed_at) return json({ completed: true, alreadyCompleted: true });

	const presentStudents = await env.DB.prepare(
		`SELECT student_id FROM session_participants
		 WHERE session_id = ? AND attendance = 'present'`
	)
		.bind(session.id)
		.all<{ student_id: number }>();

	await env.DB.batch([
		env.DB.prepare(
			`INSERT OR IGNORE INTO class_lesson_history (class_id, lesson_id, session_id)
			 VALUES (?, ?, ?)`
		).bind(session.class_id, session.lesson_id, session.id),
		...presentStudents.results.map((participant) => env.DB.prepare(
			`INSERT OR IGNORE INTO student_lesson_progress (student_id, lesson_id, session_id)
			 VALUES (?, ?, ?)`
		).bind(participant.student_id, session.lesson_id, session.id)),
		env.DB.prepare(
			`UPDATE sessions SET completed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
		).bind(session.id),
	]);

	return json({ completed: true, studentsRecorded: presentStudents.results.length });
}

export async function getStudentSession(
	_req: Request,
	env: Env,
	params: Params,
	user: AuthedStudent
): Promise<Response> {
	const row = await env.DB.prepare(SESSION_QUERY + " WHERE s.token = ? AND s.status = 'active'")
		.bind(params.token)
		.first<{
			id: number;
			token: string;
			status: 'active';
			current_reader_id: number | null;
			class_id: number;
			class_name: string;
			lesson_id: number | null;
			lesson_title: string | null;
			reading_passage: string | null;
			completed_at: string | null;
		vocabulary: string | null;
		pronunciation: string | null;
		etymology: string | null;
		grammar: string | null;
		comprehension: string | null;
		}>();
	if (!row) return json({ error: 'This session is no longer active or the link is invalid.' }, 404);
	const participant = await env.DB.prepare(
		`SELECT id FROM session_participants
		 WHERE session_id = ? AND student_id = ? AND attendance = 'present'`
	)
		.bind(row.id, user.id)
		.first<{ id: number }>();
	if (!participant) return json({ error: 'You are not marked present for this session.' }, 403);

	await env.DB.prepare(
		`UPDATE session_participants SET is_connected = 1,
		 connected_at = COALESCE(connected_at, datetime('now')), disconnected_at = NULL
		 WHERE id = ?`
	)
		.bind(participant.id)
		.run();

	return json({ session: {
		token: row.token,
		status: row.status,
		class: { id: row.class_id, name: row.class_name },
		lesson: formatSessionLesson(row),
		currentReaderId: row.current_reader_id,
		completedAt: row.completed_at,
		isCompleted: row.completed_at !== null,
		participants: await roster(env, row.id),
	} });
}
