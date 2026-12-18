import { json, badRequest, notFound } from '../lib/response';
import type { Env } from '../types';
import type { AuthedInstructor } from '../lib/auth';
import type { Params } from '../lib/router';

type LessonRow = {
	id: number;
	title: string;
	level_id: number;
	level_code: string;
	level_label: string;
	sort_order: number | null;
	reading_passage: string | null;
	vocabulary: string | null;
	pronunciation: string | null;
	etymology: string | null;
	grammar: string | null;
	comprehension: string | null;
	prerequisites: string | null;
	metadata: string | null;
	is_published: number;
	created_at: string;
	updated_at: string;
};

const LESSON_QUERY = `
	SELECT l.*, lv.code AS level_code, lv.label AS level_label
	FROM lessons l JOIN levels lv ON lv.id = l.level_id
`;

function formatLesson(row: LessonRow) {
	const decode = (value: string | null) => {
		if (!value) return [];
		try {
			return JSON.parse(value) as unknown;
		} catch {
			return [];
		}
	};
	return {
		id: row.id,
		title: row.title,
		level: { id: row.level_id, code: row.level_code, label: row.level_label },
		sortOrder: row.sort_order,
		readingPassage: row.reading_passage ?? '',
		vocabulary: decode(row.vocabulary),
		pronunciation: decode(row.pronunciation),
		etymology: decode(row.etymology),
		grammar: decode(row.grammar),
		comprehension: decode(row.comprehension),
		prerequisites: decode(row.prerequisites),
		metadata: decode(row.metadata),
		isPublished: row.is_published === 1,
		createdAt: row.created_at,
		updatedAt: row.updated_at,
	};
}

const JSON_FIELDS = [
	'vocabulary',
	'pronunciation',
	'etymology',
	'grammar',
	'comprehension',
	'prerequisites',
	'metadata',
] as const;

type LessonBody = {
	title?: string;
	levelId?: number;
	sortOrder?: number | null;
	readingPassage?: string;
	isPublished?: boolean;
	[key: string]: unknown;
};

function encodedJsonFields(body: LessonBody): Record<string, string | null> | Response {
	const values: Record<string, string | null> = {};
	for (const key of JSON_FIELDS) {
		if (!(key in body)) continue;
		const value = body[key];
		if (value !== null && !Array.isArray(value) && (key !== 'metadata' || typeof value !== 'object')) {
			return badRequest(`${key} must be a JSON array${key === 'metadata' ? ' or object' : ''}`);
		}
		values[key] = value === null ? null : JSON.stringify(value);
	}
	return values;
}

export async function listLessons(
	_req: Request,
	env: Env,
	_params: Params,
	_user: AuthedInstructor
): Promise<Response> {
	const { results } = await env.DB.prepare(
		LESSON_QUERY + ' ORDER BY lv.sort_order, l.sort_order, l.title COLLATE NOCASE'
	).all<LessonRow>();
	return json({ lessons: results.map(formatLesson) });
}

export async function getLesson(
	_req: Request,
	env: Env,
	params: Params,
	_user: AuthedInstructor
): Promise<Response> {
	const row = await env.DB.prepare(LESSON_QUERY + ' WHERE l.id = ?')
		.bind(params.id)
		.first<LessonRow>();
	if (!row) return notFound();
	return json({ lesson: formatLesson(row) });
}

export async function createLesson(
	req: Request,
	env: Env,
	_params: Params,
	_user: AuthedInstructor
): Promise<Response> {
	const body = (await req.json().catch(() => null)) as LessonBody | null;
	const title = body?.title?.trim();
	const levelId = body?.levelId;
	if (!body || !title) return badRequest('title is required');
	if (title.length > 160) return badRequest('title must be 160 characters or fewer');
	if (!Number.isInteger(levelId) || !levelId) return badRequest('levelId is required');
	if (typeof body.readingPassage !== 'string' || !body.readingPassage.trim()) {
		return badRequest('readingPassage is required');
	}

	const level = await env.DB.prepare('SELECT id FROM levels WHERE id = ?').bind(levelId).first();
	if (!level) return badRequest('Invalid levelId');
	const encoded = encodedJsonFields(body);
	if (encoded instanceof Response) return encoded;

	const result = await env.DB.prepare(
		`INSERT INTO lessons (title, level_id, sort_order, reading_passage, vocabulary,
		 pronunciation, etymology, grammar, comprehension, prerequisites, metadata)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	)
		.bind(
			title,
			levelId,
			Number.isInteger(body.sortOrder) ? body.sortOrder : null,
			body.readingPassage.trim(),
			encoded.vocabulary ?? null,
			encoded.pronunciation ?? null,
			encoded.etymology ?? null,
			encoded.grammar ?? null,
			encoded.comprehension ?? null,
			encoded.prerequisites ?? null,
			encoded.metadata ?? null
		)
		.run();

	const row = await env.DB.prepare(LESSON_QUERY + ' WHERE l.id = ?')
		.bind(result.meta.last_row_id)
		.first<LessonRow>();
	return json({ lesson: formatLesson(row!) }, 201);
}

export async function updateLesson(
	req: Request,
	env: Env,
	params: Params,
	_user: AuthedInstructor
): Promise<Response> {
	const body = (await req.json().catch(() => null)) as LessonBody | null;
	if (!body) return badRequest('Invalid JSON');

	const current = await env.DB.prepare('SELECT id FROM lessons WHERE id = ?')
		.bind(params.id)
		.first();
	if (!current) return notFound();

	const assignments: string[] = [];
	const bindings: Array<string | number | null> = [];
	if ('title' in body) {
		const title = typeof body.title === 'string' ? body.title.trim() : '';
		if (!title) return badRequest('title cannot be empty');
		if (title.length > 160) return badRequest('title must be 160 characters or fewer');
		assignments.push('title = ?');
		bindings.push(title);
	}
	if ('levelId' in body) {
		if (!Number.isInteger(body.levelId) || !body.levelId) return badRequest('Invalid levelId');
		const level = await env.DB.prepare('SELECT id FROM levels WHERE id = ?').bind(body.levelId).first();
		if (!level) return badRequest('Invalid levelId');
		assignments.push('level_id = ?');
		bindings.push(body.levelId);
	}
	if ('sortOrder' in body) {
		assignments.push('sort_order = ?');
		bindings.push(Number.isInteger(body.sortOrder) ? body.sortOrder as number : null);
	}
	if ('readingPassage' in body) {
		if (typeof body.readingPassage !== 'string' || !body.readingPassage.trim()) {
			return badRequest('readingPassage cannot be empty');
		}
		assignments.push('reading_passage = ?');
		bindings.push(body.readingPassage.trim());
	}
	const encoded = encodedJsonFields(body);
	if (encoded instanceof Response) return encoded;
	for (const key of JSON_FIELDS) {
		if (!(key in encoded)) continue;
		assignments.push(`${key} = ?`);
		bindings.push(encoded[key]);
	}
	if ('isPublished' in body) {
		if (typeof body.isPublished !== 'boolean') return badRequest('isPublished must be a boolean');
		assignments.push('is_published = ?');
		bindings.push(body.isPublished ? 1 : 0);
	}
	if (assignments.length === 0) return badRequest('No lesson fields provided');

	assignments.push("updated_at = datetime('now')");
	bindings.push(params.id);
	await env.DB.prepare(`UPDATE lessons SET ${assignments.join(', ')} WHERE id = ?`)
		.bind(...bindings)
		.run();

	const row = await env.DB.prepare(LESSON_QUERY + ' WHERE l.id = ?')
		.bind(params.id)
		.first<LessonRow>();
	return json({ lesson: formatLesson(row!) });
}
