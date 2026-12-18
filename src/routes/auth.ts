import { verifyPassword, generateToken } from '../lib/crypto';
import { json, badRequest, unauthorized } from '../lib/response';
import type { Env } from '../types';
import type { AuthedUser } from '../lib/auth';
import type { Params } from '../lib/router';

const INSTRUCTOR_TTL_HOURS = 8;
const STUDENT_TTL_DAYS = 30;

function expiresAt(hours: number): string {
	const d = new Date();
	d.setHours(d.getHours() + hours);
	return d.toISOString().replace('T', ' ').slice(0, 19);
}

// POST /auth/instructor/login  — name + password (code)
export async function instructorLogin(
	request: Request,
	env: Env,
	_params: Params,
	_user: null
): Promise<Response> {
	const body = (await request.json().catch(() => null)) as {
		name?: string;
		password?: string;
	} | null;
	if (!body) return badRequest('Invalid JSON');

	const { name, password } = body;
	if (!name || !password) return badRequest('name and password are required');

	const instructor = await env.DB.prepare(
		'SELECT id, name, login_name, password_hash FROM instructors WHERE lower(login_name) = lower(?)'
	)
		.bind(name.trim())
		.first<{ id: number; name: string; login_name: string; password_hash: string }>();

	if (!instructor) return unauthorized('Invalid name or password');

	const valid = await verifyPassword(password, instructor.password_hash);
	if (!valid) return unauthorized('Invalid name or password');

	const token = generateToken();
	await env.DB.prepare(
		`INSERT INTO auth_tokens (token, token_type, instructor_id, expires_at)
		 VALUES (?, 'instructor', ?, ?)`
	)
		.bind(token, instructor.id, expiresAt(INSTRUCTOR_TTL_HOURS))
		.run();

	return json({
		token,
		user: { type: 'instructor', id: instructor.id, name: instructor.name },
	});
}

// POST /auth/student/login  — name + 4-digit code
export async function studentLogin(
	request: Request,
	env: Env,
	_params: Params,
	_user: null
): Promise<Response> {
	const body = (await request.json().catch(() => null)) as {
		firstName?: string;
		accessCode?: string;
	} | null;
	if (!body) return badRequest('Invalid JSON');

	const { firstName, accessCode } = body;
	if (!firstName || !accessCode) return badRequest('firstName and accessCode are required');
	if (!/^\d{4}$/.test(accessCode)) return badRequest('accessCode must be 4 digits');

	const student = await env.DB.prepare(
		`SELECT s.id, s.first_name, s.access_code, l.code AS level_code
		 FROM students s
		 JOIN levels l ON l.id = s.level_id
		 WHERE lower(s.first_name) = lower(?) AND s.access_code = ? AND s.is_active = 1`
	)
		.bind(firstName.trim(), accessCode)
		.first<{ id: number; first_name: string; access_code: string; level_code: string }>();

	if (!student) return unauthorized('Invalid name or access code');

	const token = generateToken();
	await env.DB.prepare(
		`INSERT INTO auth_tokens (token, token_type, student_id, expires_at)
		 VALUES (?, 'student', ?, ?)`
	)
		.bind(token, student.id, expiresAt(STUDENT_TTL_DAYS * 24))
		.run();

	return json({
		token,
		user: {
			type: 'student',
			id: student.id,
			firstName: student.first_name,
			levelCode: student.level_code,
		},
	});
}

// POST /auth/logout
export async function logout(
	request: Request,
	env: Env,
	_params: Params,
	user: AuthedUser
): Promise<Response> {
	const header = request.headers.get('Authorization') ?? '';
	const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
	if (user.type === 'student') {
		await env.DB.prepare(
			`UPDATE session_participants SET is_connected = 0, disconnected_at = datetime('now')
			 WHERE student_id = ? AND is_connected = 1`
		)
			.bind(user.id)
			.run();
	}
	if (token) {
		await env.DB.prepare('DELETE FROM auth_tokens WHERE token = ?').bind(token).run();
	}
	return json({ ok: true });
}

// GET /auth/me
export async function me(
	_request: Request,
	_env: Env,
	_params: Params,
	user: AuthedUser
): Promise<Response> {
	return json({ user });
}
