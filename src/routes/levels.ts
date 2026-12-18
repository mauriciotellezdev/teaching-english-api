import { json } from '../lib/response';
import type { Env } from '../types';
import type { AuthedInstructor } from '../lib/auth';
import type { Params } from '../lib/router';

export async function listLevels(
	_req: Request,
	env: Env,
	_params: Params,
	_user: AuthedInstructor
): Promise<Response> {
	const { results } = await env.DB.prepare(
		'SELECT id, code, label, description FROM levels ORDER BY sort_order ASC'
	).all<{ id: number; code: string; label: string; description: string }>();
	return json({ levels: results });
}
