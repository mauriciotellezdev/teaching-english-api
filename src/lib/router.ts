import type { Env } from '../types';
import type { AuthedInstructor, AuthedStudent, AuthedUser } from './auth';

export type Params = Record<string, string>;

export type Handler<U extends AuthedUser | null = AuthedUser | null> = (
	req: Request,
	env: Env,
	params: Params,
	user: U
) => Promise<Response>;

interface Route {
	method: string;
	pattern: RegExp;
	paramNames: string[];
	handler: Handler<AuthedUser | null>;
	requireAuth: false | 'any' | 'instructor' | 'student';
}

export class Router {
	private routes: Route[] = [];

	private add(
		method: string,
		path: string,
		handler: Handler<AuthedUser | null>,
		requireAuth: false | 'any' | 'instructor' | 'student'
	) {
		const paramNames: string[] = [];
		const pattern = new RegExp(
			'^' +
				path.replace(/:([a-zA-Z]+)/g, (_: string, name: string) => {
					paramNames.push(name);
					return '([^/]+)';
				}) +
				'$'
		);
		this.routes.push({ method, pattern, paramNames, handler, requireAuth });
	}

	public(method: string, path: string, handler: Handler<null>) {
		this.add(method, path, handler as Handler<AuthedUser | null>, false);
		return this;
	}

	instructor(method: string, path: string, handler: Handler<AuthedInstructor>) {
		this.add(method, path, handler as Handler<AuthedUser | null>, 'instructor');
		return this;
	}

	student(method: string, path: string, handler: Handler<AuthedStudent>) {
		this.add(method, path, handler as Handler<AuthedUser | null>, 'student');
		return this;
	}

	authed(method: string, path: string, handler: Handler<AuthedUser>) {
		this.add(method, path, handler as Handler<AuthedUser | null>, 'any');
		return this;
	}

	match(method: string, pathname: string): { route: Route; params: Params } | null {
		for (const route of this.routes) {
			if (route.method !== method) continue;
			const m = pathname.match(route.pattern);
			if (!m) continue;
			const params: Params = {};
			route.paramNames.forEach((name, i) => {
				params[name] = m[i + 1];
			});
			return { route, params };
		}
		return null;
	}
}
