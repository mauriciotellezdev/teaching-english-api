const CORS_HEADERS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
	'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export function json(data: unknown, status = 200): Response {
	return new Response(JSON.stringify(data), {
		status,
		headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
	});
}

export function preflight(): Response {
	return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export function notFound(): Response {
	return json({ error: 'Not found' }, 404);
}

export function unauthorized(message = 'Unauthorized'): Response {
	return json({ error: message }, 401);
}

export function badRequest(message: string): Response {
	return json({ error: message }, 400);
}

export function serverError(message = 'Internal server error'): Response {
	return json({ error: message }, 500);
}
