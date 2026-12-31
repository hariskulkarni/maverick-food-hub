/** The whole starter library, and the check that tells whether a stored module still has the same text. */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { SeedModule } from '../types';
import { RIDER_MODULES } from './rider';
import { RIDER_MORE_MODULES } from './rider-more';
import { STAFF_MODULES } from './staff';
import { STAFF_MORE_MODULES } from './staff-more';

const TELUGU = path.join(__dirname, '../../../../content/training/te');

/** Adds content/training/te/<slug>.json: the texts of the module, its lessons and its questions, in the same order. */
export function withTelugu(m: SeedModule, dir = TELUGU): SeedModule {
  const file = path.join(dir, `${m.slug}.json`);
  if (!existsSync(file)) return m;
  const te = JSON.parse(readFileSync(file, 'utf8'));
  for (const list of ['lessons', 'questions'] as const)
    if (te[list]?.length !== m[list].length) throw new Error(`${m.slug}.json: ${te[list]?.length ?? 0} ${list}, the module has ${m[list].length}`);
  const add = <T extends { translations?: object }>(x: T, text: object): T => ({ ...x, translations: { ...x.translations, te: text } });
  return {
    ...add(m, { title: te.title, summary: te.summary }),
    lessons: m.lessons.map((l, i) => add(l, te.lessons[i])),
    questions: m.questions.map((q, i) => add(q, te.questions[i])),
  };
}

export const SEED_LIBRARY: SeedModule[] = [...RIDER_MODULES, ...RIDER_MORE_MODULES, ...STAFF_MODULES, ...STAFF_MORE_MODULES].map((m) => withTelugu(m));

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
