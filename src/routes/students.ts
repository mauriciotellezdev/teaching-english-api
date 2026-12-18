import { json, badRequest, notFound } from '../lib/response';
import type { Env } from '../types';
import type { AuthedInstructor } from '../lib/auth';
import type { Params } from '../lib/router';

function randomAccessCode(): string {
	// 4-digit code: 0000–9999, zero-padded
	const n = crypto.getRandomValues(new Uint16Array(1))[0] % 10000;
	return n.toString().padStart(4, '0');
}

type StudentRow = {
	id: number;
	first_name: string;
	access_code: string;
	level_id: number;
	level_code: string;
	level_label: string;
	is_active: number;
	whatsapp_number: string | null;
	class_id: number | null;
	class_name: string | null;
	created_at: string;
};

function formatStudent(row: StudentRow) {
	return {
		id: row.id,
		firstName: row.first_name,
		accessCode: row.access_code,
		level: { id: row.level_id, code: row.level_code, label: row.level_label },
		isActive: row.is_active === 1,
		whatsappNumber: row.whatsapp_number,
		class: row.class_id ? { id: row.class_id, name: row.class_name } : null,
		createdAt: row.created_at,
	};
}

const BASE_QUERY = `
	SELECT
		s.id, s.first_name, s.access_code, s.level_id, s.is_active, s.created_at,
		s.whatsapp_number,
		l.code AS level_code, l.label AS level_label,
		c.id AS class_id, c.name AS class_name
	FROM students s
	JOIN levels l ON l.id = s.level_id
	LEFT JOIN class_memberships cm ON cm.student_id = s.id
	LEFT JOIN classes c ON c.id = cm.class_id
`;

// GET /students
export async function listStudents(
	_req: Request,
	env: Env,
	_params: Params,
	_user: AuthedInstructor
): Promise<Response> {
	const { results } = await env.DB.prepare(
		BASE_QUERY + ' ORDER BY s.first_name ASC'
	).all<StudentRow>();
	return json({ students: results.map(formatStudent) });
}

// GET /students/:id
export async function getStudent(
	_req: Request,
	env: Env,
	params: Params,
	_user: AuthedInstructor
): Promise<Response> {
	const row = await env.DB.prepare(
		BASE_QUERY + ' WHERE s.id = ?'
	)
		.bind(params.id)
		.first<StudentRow>();
	if (!row) return notFound();
	return json({ student: formatStudent(row) });
}

// POST /students
export async function createStudent(
	req: Request,
	env: Env,
	_params: Params,
	_user: AuthedInstructor
): Promise<Response> {
	const body = (await req.json().catch(() => null)) as {
		firstName?: string;
		levelId?: number;
		whatsappNumber?: string;
	} | null;
	if (!body) return badRequest('Invalid JSON');

	const firstName = body.firstName?.trim();
	if (!firstName) return badRequest('firstName is required');

	const levelId = body.levelId;
	if (!levelId || typeof levelId !== 'number') return badRequest('levelId is required');

	const whatsappNumber = body.whatsappNumber?.trim() || null;

	// Verify level exists
	const level = await env.DB.prepare('SELECT id FROM levels WHERE id = ?').bind(levelId).first();
	if (!level) return badRequest('Invalid levelId');

	// WhatsApp number uniqueness check
	if (whatsappNumber) {
		const existing = await env.DB.prepare(
			'SELECT id FROM students WHERE whatsapp_number = ?'
		).bind(whatsappNumber).first();
		if (existing) return badRequest('A student with that WhatsApp number already exists');
	}

	const accessCode = randomAccessCode();

	const result = await env.DB.prepare(
		`INSERT INTO students (first_name, access_code, level_id, whatsapp_number) VALUES (?, ?, ?, ?)`
	)
		.bind(firstName, accessCode, levelId, whatsappNumber)
		.run();

	const newId = result.meta.last_row_id;
	const row = await env.DB.prepare(BASE_QUERY + ' WHERE s.id = ?').bind(newId).first<StudentRow>();

	return json({ student: formatStudent(row!), accessCode }, 201);
}

// PATCH /students/:id/name
export async function updateStudentName(
	req: Request,
	env: Env,
	params: Params,
	_user: AuthedInstructor
): Promise<Response> {
	const body = (await req.json().catch(() => null)) as { firstName?: string } | null;
	if (!body) return badRequest('Invalid JSON');

	const firstName = body.firstName?.trim();
	if (!firstName) return badRequest('firstName is required');

	const existing = await env.DB.prepare('SELECT id FROM students WHERE id = ?')
		.bind(params.id)
		.first();
	if (!existing) return notFound();

	await env.DB.prepare(
		`UPDATE students SET first_name = ?, updated_at = datetime('now') WHERE id = ?`
	)
		.bind(firstName, params.id)
		.run();

	const row = await env.DB.prepare(BASE_QUERY + ' WHERE s.id = ?')
		.bind(params.id)
		.first<StudentRow>();

	return json({ student: formatStudent(row!) });
}

// PATCH /students/:id/level
export async function updateStudentLevel(
	req: Request,
	env: Env,
	params: Params,
	_user: AuthedInstructor
): Promise<Response> {
	const body = (await req.json().catch(() => null)) as { levelId?: number } | null;
	const levelId = body?.levelId;
	if (!Number.isInteger(levelId) || !levelId) return badRequest('levelId is required');

	const student = await env.DB.prepare('SELECT id FROM students WHERE id = ?')
		.bind(params.id)
		.first();
	if (!student) return notFound();

	const level = await env.DB.prepare('SELECT id FROM levels WHERE id = ?').bind(levelId).first();
	if (!level) return badRequest('Invalid levelId');

	await env.DB.prepare(
		`UPDATE students SET level_id = ?, updated_at = datetime('now') WHERE id = ?`
	)
		.bind(levelId, params.id)
		.run();

	const row = await env.DB.prepare(BASE_QUERY + ' WHERE s.id = ?')
		.bind(params.id)
		.first<StudentRow>();
	return json({ student: formatStudent(row!) });
}

// POST /students/:id/archive
export async function archiveStudent(
	_req: Request,
	env: Env,
	params: Params,
	_user: AuthedInstructor
): Promise<Response> {
	const existing = await env.DB.prepare('SELECT id, is_active FROM students WHERE id = ?')
		.bind(params.id)
		.first<{ id: number; is_active: number }>();
	if (!existing) return notFound();

	const newState = existing.is_active === 1 ? 0 : 1;
	await env.DB.prepare(
		`UPDATE students SET is_active = ?, updated_at = datetime('now') WHERE id = ?`
	)
		.bind(newState, params.id)
		.run();

	return json({ isActive: newState === 1 });
}

// POST /students/:id/reset-code
export async function resetAccessCode(
	_req: Request,
	env: Env,
	params: Params,
	_user: AuthedInstructor
): Promise<Response> {
	const existing = await env.DB.prepare('SELECT id FROM students WHERE id = ?')
		.bind(params.id)
		.first();
	if (!existing) return notFound();

	const newCode = randomAccessCode();
	await env.DB.prepare(
		`UPDATE students SET access_code = ?, updated_at = datetime('now') WHERE id = ?`
	)
		.bind(newCode, params.id)
		.run();

	return json({ accessCode: newCode });
}
