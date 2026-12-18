import { json, badRequest, notFound } from '../lib/response';
import type { Env } from '../types';
import type { AuthedInstructor } from '../lib/auth';
import type { Params } from '../lib/router';

type ClassRow = { id: number; name: string; created_at: string; student_count?: number };

export async function listClasses(
	_req: Request,
	env: Env,
	_params: Params,
	user: AuthedInstructor
): Promise<Response> {
	const { results } = await env.DB.prepare(
		`SELECT c.id, c.name, c.created_at, COUNT(cm.student_id) AS student_count
		 FROM classes c
		 LEFT JOIN class_memberships cm ON cm.class_id = c.id
		 WHERE c.instructor_id = ? AND c.is_active = 1
		 GROUP BY c.id
		 ORDER BY c.name COLLATE NOCASE`
	)
		.bind(user.id)
		.all<ClassRow>();

	return json({ classes: results.map((row) => ({
		id: row.id,
		name: row.name,
		studentCount: row.student_count ?? 0,
		createdAt: row.created_at,
	})) });
}

export async function createClass(
	req: Request,
	env: Env,
	_params: Params,
	user: AuthedInstructor
): Promise<Response> {
	const body = (await req.json().catch(() => null)) as { name?: string } | null;
	const name = body?.name?.trim();
	if (!name) return badRequest('Class name is required');
	if (name.length > 80) return badRequest('Class name must be 80 characters or fewer');

	const result = await env.DB.prepare(
		'INSERT INTO classes (name, instructor_id) VALUES (?, ?)'
	)
		.bind(name, user.id)
		.run();

	return json({ class: { id: result.meta.last_row_id, name } }, 201);
}

export async function getClass(
	_req: Request,
	env: Env,
	params: Params,
	user: AuthedInstructor
): Promise<Response> {
	const row = await env.DB.prepare(
		`SELECT id, name, created_at FROM classes
		 WHERE id = ? AND instructor_id = ? AND is_active = 1`
	)
		.bind(params.id, user.id)
		.first<ClassRow>();
	if (!row) return notFound();

	const { results } = await env.DB.prepare(
		`SELECT s.id, s.first_name, l.code AS level_code, l.label AS level_label
		 FROM class_memberships cm
		 JOIN students s ON s.id = cm.student_id
		 JOIN levels l ON l.id = s.level_id
		 WHERE cm.class_id = ? AND s.is_active = 1
		 ORDER BY s.first_name COLLATE NOCASE`
	)
		.bind(params.id)
		.all<{ id: number; first_name: string; level_code: string; level_label: string }>();

	return json({
		class: {
			id: row.id,
			name: row.name,
			createdAt: row.created_at,
			students: results.map((student) => ({
				id: student.id,
				firstName: student.first_name,
				level: { code: student.level_code, label: student.level_label },
			})),
		},
	});
}

export async function renameClass(
	req: Request,
	env: Env,
	params: Params,
	user: AuthedInstructor
): Promise<Response> {
	const body = (await req.json().catch(() => null)) as { name?: string } | null;
	const name = body?.name?.trim();
	if (!name) return badRequest('Class name is required');
	if (name.length > 80) return badRequest('Class name must be 80 characters or fewer');

	const result = await env.DB.prepare(
		`UPDATE classes SET name = ?, updated_at = datetime('now')
		 WHERE id = ? AND instructor_id = ? AND is_active = 1`
	)
		.bind(name, params.id, user.id)
		.run();
	if (!result.meta.changes) return notFound();

	return json({ class: { id: Number(params.id), name } });
}

export async function assignStudent(
	req: Request,
	env: Env,
	params: Params,
	user: AuthedInstructor
): Promise<Response> {
	const body = (await req.json().catch(() => null)) as { studentId?: number } | null;
	const studentId = body?.studentId;
	if (!Number.isInteger(studentId) || !studentId) return badRequest('studentId is required');

	const classRow = await env.DB.prepare(
		'SELECT id FROM classes WHERE id = ? AND instructor_id = ? AND is_active = 1'
	)
		.bind(params.id, user.id)
		.first();
	if (!classRow) return notFound();

	const student = await env.DB.prepare(
		'SELECT id FROM students WHERE id = ? AND is_active = 1'
	)
		.bind(studentId)
		.first();
	if (!student) return badRequest('Active student not found');

	await env.DB.prepare(
		`INSERT INTO class_memberships (student_id, class_id) VALUES (?, ?)
		 ON CONFLICT(student_id) DO UPDATE SET class_id = excluded.class_id`
	)
		.bind(studentId, params.id)
		.run();

	return json({ assigned: true });
}

export async function removeStudent(
	_req: Request,
	env: Env,
	params: Params,
	user: AuthedInstructor
): Promise<Response> {
	const classRow = await env.DB.prepare(
		'SELECT id FROM classes WHERE id = ? AND instructor_id = ? AND is_active = 1'
	)
		.bind(params.id, user.id)
		.first();
	if (!classRow) return notFound();

	await env.DB.prepare(
		'DELETE FROM class_memberships WHERE class_id = ? AND student_id = ?'
	)
		.bind(params.id, params.studentId)
		.run();

	return json({ removed: true });
}
