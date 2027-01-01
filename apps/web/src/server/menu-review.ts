/** The part of an import request that every import shares: look first, answer what is uncertain, then save exactly that. */
import { z } from 'zod';
import { OpenQuestionsError, PreviewChangedError, UnknownCategoryError } from './menu-io';

/** What the person chose on the review screen, and the code of the preview they agreed to. */
export const ReviewFields = {
  want: z.enum(['preview']).optional(),
  answers: z.record(z.string().max(10_100), z.string().max(10_100)).default({}),
  check: z.string().max(100).optional(),
};

/** The answer for an import that was refused before anything was saved; null for any other error. */
export function importRefusal(e: unknown): Response | null {
  if (e instanceof UnknownCategoryError) return Response.json({ error: 'That category is not on this menu any more. Choose another one.', reason: 'no_category' }, { status: 404 });
  if (e instanceof PreviewChangedError) return Response.json({ error: 'The menu changed since you looked. Check the preview again. Nothing was saved.', reason: 'preview_changed' }, { status: 409 });
  if (e instanceof OpenQuestionsError) return Response.json({ error: 'Some rows need your choice first. Nothing was saved.', reason: 'questions' }, { status: 409 });
  return null;
}
