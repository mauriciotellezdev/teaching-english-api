import { preflight, json, notFound, unauthorized } from './lib/response';
import { resolveAuth } from './lib/auth';
import { Router } from './lib/router';
import { instructorLogin, studentLogin, logout, me } from './routes/auth';
import {
	listStudents,
	getStudent,
	createStudent,
	updateStudentName,
	archiveStudent,
	resetAccessCode,
} from './routes/students';
import { listLevels } from './routes/levels';
import type { Env } from './types';

const router = new Router();

// Public
router.public('GET', '/health', async () => json({ status: 'ok', service: 'english-learning-api' }));
router.public('POST', '/auth/instructor/login', instructorLogin);
router.public('POST', '/auth/student/login', studentLogin);

// Authenticated (any role)
router.authed('POST', '/auth/logout', logout);
router.authed('GET', '/auth/me', me);

// Instructor-only: levels
router.instructor('GET', '/levels', listLevels);

// Instructor-only: students
router.instructor('GET', '/students', listStudents);
router.instructor('POST', '/students', createStudent);
router.instructor('GET', '/students/:id', getStudent);
router.instructor('PATCH', '/students/:id/name', updateStudentName);
router.instructor('POST', '/students/:id/archive', archiveStudent);
router.instructor('POST', '/students/:id/reset-code', resetAccessCode);

export default {
	async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);

		if (request.method === 'OPTIONS') return preflight();

		const matched = router.match(request.method, url.pathname);
		if (!matched) return notFound();

		const { route, params } = matched;

		if (route.requireAuth === false) {
			return route.handler(request, env, params, null);
		}

		const user = await resolveAuth(request, env);
		if (!user) return unauthorized();

		if (route.requireAuth === 'instructor' && user.type !== 'instructor') {
			return unauthorized('Instructor access required');
		}
		if (route.requireAuth === 'student' && user.type !== 'student') {
			return unauthorized('Student access required');
		}

		return route.handler(request, env, params, user);
	},
} satisfies ExportedHandler<Env>;
