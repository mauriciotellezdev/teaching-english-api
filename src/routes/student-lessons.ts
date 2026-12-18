import { json, notFound } from '../lib/response';
import type { Env } from '../types';
import type { AuthedStudent } from '../lib/auth';
import type { Params } from '../lib/router';

function decode(value: string | null): unknown[] {
	if (!value) return [];
	try {
		const parsed: unknown = JSON.parse(value);
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

export async function listCompletedLessons(
	_req: Request,
	env: Env,
	_params: Params,
	user: AuthedStudent
): Promise<Response> {
	const { results } = await env.DB.prepare(
		`SELECT l.id, l.title, lv.label AS level_label, slp.completed_at
		 FROM student_lesson_progress slp
		 JOIN lessons l ON l.id = slp.lesson_id
		 JOIN levels lv ON lv.id = l.level_id
		 WHERE slp.student_id = ?
		 ORDER BY slp.completed_at DESC, l.title COLLATE NOCASE`
	)
		.bind(user.id)
		.all<{ id: number; title: string; level_label: string; completed_at: string }>();
	return json({ lessons: results.map((row) => ({
		id: row.id,
		title: row.title,
		levelLabel: row.level_label,
		completedAt: row.completed_at,
	})) });
}

export async function getCompletedLesson(
	_req: Request,
	env: Env,
	params: Params,
	user: AuthedStudent
): Promise<Response> {
	const row = await env.DB.prepare(
		`SELECT l.id, l.title, l.reading_passage, l.vocabulary, l.pronunciation,
		 l.etymology, l.grammar, l.comprehension, lv.label AS level_label,
		 slp.completed_at
		 FROM student_lesson_progress slp
		 JOIN lessons l ON l.id = slp.lesson_id
		 JOIN levels lv ON lv.id = l.level_id
		 WHERE slp.student_id = ? AND l.id = ?`
	)
		.bind(user.id, params.id)
		.first<{
			id: number;
			title: string;
			reading_passage: string | null;
			vocabulary: string | null;
			pronunciation: string | null;
			etymology: string | null;
			grammar: string | null;
			comprehension: string | null;
			level_label: string;
			completed_at: string;
		}>();
	if (!row) return notFound();
	return json({ lesson: {
		id: row.id,
		title: row.title,
		levelLabel: row.level_label,
		completedAt: row.completed_at,
		readingPassage: row.reading_passage ?? '',
		vocabulary: decode(row.vocabulary),
		pronunciation: decode(row.pronunciation),
		etymology: decode(row.etymology),
		grammar: decode(row.grammar),
		comprehension: decode(row.comprehension),
	} });
}
