import type { Env } from '../types';
import { unauthorized } from './response';

export type AuthedInstructor = { type: 'instructor'; id: number; email: string; name: string };
export type AuthedStudent = { type: 'student'; id: number; firstName: string };
export type AuthedUser = AuthedInstructor | AuthedStudent;

/** Resolves a Bearer token from the Authorization header to an authenticated user. */
export async function resolveAuth(request: Request, env: Env): Promise<AuthedUser | null> {
	const header = request.headers.get('Authorization') ?? '';
	if (!header.startsWith('Bearer ')) return null;
	const token = header.slice(7).trim();
	if (!token) return null;

	const row = await env.DB.prepare(
		`SELECT
			at.token_type,
			at.instructor_id,
			at.student_id,
			i.email,
			i.name AS instructor_name,
			s.first_name
		FROM auth_tokens at
		LEFT JOIN instructors i ON i.id = at.instructor_id
		LEFT JOIN students   s ON s.id = at.student_id
		WHERE at.token = ?
		  AND datetime(at.expires_at) > datetime('now')`
	)
		.bind(token)
		.first<{
			token_type: 'instructor' | 'student';
			instructor_id: number | null;
			student_id: number | null;
			email: string | null;
			instructor_name: string | null;
			first_name: string | null;
		}>();

	if (!row) return null;

	if (row.token_type === 'instructor' && row.instructor_id && row.email && row.instructor_name) {
		return { type: 'instructor', id: row.instructor_id, email: row.email, name: row.instructor_name };
	}

	if (row.token_type === 'student' && row.student_id && row.first_name) {
		return { type: 'student', id: row.student_id, firstName: row.first_name };
	}

	return null;
}

/** Middleware: requires any authenticated user. */
export async function requireAuth(
	request: Request,
	env: Env
): Promise<{ user: AuthedUser } | Response> {
	const user = await resolveAuth(request, env);
	if (!user) return unauthorized();
	return { user };
}

/** Middleware: requires an authenticated instructor. */
export async function requireInstructor(
	request: Request,
	env: Env
): Promise<{ user: AuthedInstructor } | Response> {
	const user = await resolveAuth(request, env);
	if (!user || user.type !== 'instructor') return unauthorized('Instructor access required');
	return { user };
}

/** Middleware: requires an authenticated student. */
export async function requireStudent(
	request: Request,
	env: Env
): Promise<{ user: AuthedStudent } | Response> {
	const user = await resolveAuth(request, env);
	if (!user || user.type !== 'student') return unauthorized('Student access required');
	return { user };
}
