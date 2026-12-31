/** The whole starter library, and the check that tells whether a stored module still has the same text. */
import type { SeedModule } from '../types';
import { RIDER_MODULES } from './rider';
import { RIDER_MORE_MODULES } from './rider-more';
import { STAFF_MODULES } from './staff';
import { STAFF_MORE_MODULES } from './staff-more';

export const SEED_LIBRARY: SeedModule[] = [...RIDER_MODULES, ...RIDER_MORE_MODULES, ...STAFF_MODULES, ...STAFF_MORE_MODULES];

type StoredModule = { title: string; summary: string | null; durationMin: number; translations?: unknown };
type StoredLesson = { kind: string; title: string; body: string; checklistItems?: unknown; translations?: unknown };
type StoredQuestion = { prompt: string; options: unknown; correctIndex: number; explanation: string | null; translations?: unknown };

/** Same text whatever the key order (Postgres reorders JSON keys) and however "nothing" is stored. */
const canon = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(canon)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v).filter(([, x]) => x != null && x !== '' && !(Array.isArray(x) && !x.length)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, canon(x)]),
        )
      : v;

export function sameContent(def: SeedModule, m: StoredModule, lessons: StoredLesson[], questions: StoredQuestion[]): boolean {
  const pick = (x: StoredModule, ls: StoredLesson[], qs: StoredQuestion[]) =>
    JSON.stringify(
      canon({
        title: x.title, summary: x.summary, durationMin: x.durationMin, translations: x.translations ?? {},
        lessons: ls.map((l) => ({ kind: l.kind, title: l.title, body: l.body ?? '', items: l.kind === 'CHECKLIST' ? l.checklistItems : null, t: l.translations })),
        questions: qs.map((q) => ({ prompt: q.prompt, options: q.options, correctIndex: q.correctIndex, explanation: q.explanation, t: q.translations })),
      }),
    );
  return pick(def, def.lessons, def.questions as StoredQuestion[]) === pick(m, lessons, questions);
}
