import { preflight, json, notFound, unauthorized } from './lib/response';
import { resolveAuth } from './lib/auth';
import { instructorLogin, studentLogin, logout, me } from './routes/auth';
import type { Env } from './types';

// Routes that require the internal API_SECRET (called from Next.js server-side)
const API_SECRET_ROUTES = /^\/api\//;

// Routes that are fully public (no auth of any kind)
const PUBLIC_ROUTES: Record<string, (req: Request, env: Env) => Promise<Response>> = {
	'GET /health': async () => json({ status: 'ok', service: 'english-learning-api' }),
	'POST /auth/instructor/login': instructorLogin,
	'POST /auth/student/login': studentLogin,
};

export default {
	async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);

		// CORS preflight
		if (request.method === 'OPTIONS') return preflight();

		const routeKey = `${request.method} ${url.pathname}`;

		// Public routes — no auth needed
		if (PUBLIC_ROUTES[routeKey]) {
			return PUBLIC_ROUTES[routeKey](request, env);
		}

		// /api/* routes require the shared API_SECRET from Next.js server
		if (API_SECRET_ROUTES.test(url.pathname)) {
			const header = request.headers.get('Authorization') ?? '';
			const token = header.startsWith('Bearer ') ? header.slice(7) : '';
			if (!env.API_SECRET || token !== env.API_SECRET) return unauthorized();
			// These routes are handled below after secret check
		}

		// All other routes require a user auth token
		const user = await resolveAuth(request, env);

		// Auth routes that need a resolved user
		if (routeKey === 'POST /auth/logout') {
			if (!user) return unauthorized();
			return logout(request, env, user);
		}
		if (routeKey === 'GET /auth/me') {
			if (!user) return unauthorized();
			return me(request, env, user);
		}

		return notFound();
	},
} satisfies ExportedHandler<Env>;
