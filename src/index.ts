export interface Env {
	API_SECRET: string;
}

function unauthorized(): Response {
	return Response.json({ error: 'Unauthorized' }, { status: 401 });
}

function cors(response: Response): Response {
	const headers = new Headers(response.headers);
	headers.set('Access-Control-Allow-Origin', '*');
	headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
	headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
	return new Response(response.body, { status: response.status, headers });
}

// Routes that don't require the shared API secret
const PUBLIC_PATHS = ['/health'];

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);

		// Handle CORS preflight
		if (request.method === 'OPTIONS') {
			return cors(new Response(null, { status: 204 }));
		}

		// Public routes
		if (PUBLIC_PATHS.includes(url.pathname)) {
			return cors(Response.json({ status: 'ok', service: 'english-learning-api' }));
		}

		// All other routes require the shared secret
		const authHeader = request.headers.get('Authorization') ?? '';
		const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';

		if (!env.API_SECRET || token !== env.API_SECRET) {
			return cors(unauthorized());
		}

		return cors(new Response('Not Found', { status: 404 }));
	},
} satisfies ExportedHandler<Env>;
