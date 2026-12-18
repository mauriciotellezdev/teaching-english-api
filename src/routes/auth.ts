import { hashPassword, verifyPassword, generateToken } from '../lib/crypto';
import { json, badRequest, unauthorized } from '../lib/response';
import type { Env } from '../types';
import type { AuthedUser } from '../lib/auth';

// Token TTL: 30 days for students (they log in rarely), 8 hours for instructors
const INSTRUCTOR_TTL_HOURS = 8;
const STUDENT_TTL_DAYS = 30;

function expiresAt(hours: number): string {
	const d = new Date();
	d.setHours(d.getHours() + hours);
	return d.toISOString().replace('T', ' ').slice(0, 19);
}

// POST /auth/instructor/login
export async function instructorLogin(request: Request, env: Env): Promise<Response> {
	let body: { email?: string; password?: string };
	try {
		body = (await request.json()) as { email?: string; password?: string };
	} catch {
		return badRequest('Invalid JSON');
	}

	const { email, password } = body;
	if (!email || !password) return badRequest('email and password are required');

	const instructor = await env.DB.prepare(
		'SELECT id, email, name, password_hash FROM instructors WHERE email = ?'
	)
		.bind(email.toLowerCase().trim())
		.first<{ id: number; email: string; name: string; password_hash: string }>();

	if (!instructor) return unauthorized('Invalid credentials');

	const valid = await verifyPassword(password, instructor.password_hash);
	if (!valid) return unauthorized('Invalid credentials');

	const token = generateToken();
	await env.DB.prepare(
		`INSERT INTO auth_tokens (token, token_type, instructor_id, expires_at)
		 VALUES (?, 'instructor', ?, ?)`
	)
		.bind(token, instructor.id, expiresAt(INSTRUCTOR_TTL_HOURS))
		.run();

	return json({
		token,
		user: { type: 'instructor', id: instructor.id, email: instructor.email, name: instructor.name },
	});
}

// POST /auth/student/login
export async function studentLogin(request: Request, env: Env): Promise<Response> {
	let body: { firstName?: string; accessCode?: string };
	try {
		body = (await request.json()) as { firstName?: string; accessCode?: string };
	} catch {
		return badRequest('Invalid JSON');
	}

	const { firstName, accessCode } = body;
	if (!firstName || !accessCode) return badRequest('firstName and accessCode are required');
	if (!/^\d{4}$/.test(accessCode)) return badRequest('accessCode must be 4 digits');

	// Case-insensitive name match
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
		user: { type: 'student', id: student.id, firstName: student.first_name, levelCode: student.level_code },
	});
}

// POST /auth/logout  (works for both roles)
export async function logout(request: Request, env: Env, user: AuthedUser): Promise<Response> {
	const header = request.headers.get('Authorization') ?? '';
	const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
	if (token) {
		await env.DB.prepare('DELETE FROM auth_tokens WHERE token = ?').bind(token).run();
	}
	return json({ ok: true });
}

// GET /auth/me
export async function me(_request: Request, _env: Env, user: AuthedUser): Promise<Response> {
	return json({ user });
}
