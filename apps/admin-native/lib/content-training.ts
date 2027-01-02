/** Training modules for the people who write them: names, the form, and what is sent. Pure: the website's tests run it. */
export type Learner = 'RIDER' | 'KITCHEN' | 'RESTAURANT_ADMIN';
export const LEARNERS: { id: Learner; label: string }[] = [{ id: 'RIDER', label: 'Riders' }, { id: 'KITCHEN', label: 'Kitchen staff' }, { id: 'RESTAURANT_ADMIN', label: 'Restaurant admins' }];
export const learnerName = (a: string) => LEARNERS.find((x) => x.id === a)?.label ?? a;
const CATEGORY: Record<string, string> = {
  ONBOARDING: 'Onboarding', SAFETY: 'Safety', CUSTOMER_SERVICE: 'Customer service', EARNINGS: 'Earnings & cash', APP_GUIDE: 'App guide', HYGIENE: 'Food safety & hygiene', KITCHEN_OPS: 'Kitchen operations', RESTAURANT_OPS: 'Restaurant operations',
};
export const categoryName = (c: string) => CATEGORY[c] ?? c;
const FOR: Record<Learner, string[]> = { RIDER: ['SAFETY', 'APP_GUIDE', 'CUSTOMER_SERVICE', 'EARNINGS', 'ONBOARDING'], KITCHEN: ['HYGIENE', 'KITCHEN_OPS', 'SAFETY'], RESTAURANT_ADMIN: ['RESTAURANT_OPS', 'HYGIENE', 'CUSTOMER_SERVICE'] };
/** `saved`: a category from before that no longer belongs to these learners stays on the list. */
export const categoriesFor = (a: Learner, saved?: string) => (saved && !FOR[a].includes(saved) ? [saved, ...FOR[a]] : FOR[a]);

export type Kind = 'TEXT' | 'IMAGE' | 'VIDEO' | 'CHECKLIST';
export const KINDS: { id: Kind; label: string }[] = [{ id: 'TEXT', label: 'Text' }, { id: 'IMAGE', label: 'Picture' }, { id: 'VIDEO', label: 'Video' }, { id: 'CHECKLIST', label: 'Checklist' }];
interface LessonText { title?: string; body?: string; checklistItems?: string[] }
interface QuestionText { prompt?: string; options?: string[]; explanation?: string }
type In<T> = Record<string, T | undefined> | null | undefined;
export interface Lesson { id?: string; kind: Kind; title: string; body: string; mediaUrl: string | null; checklistItems?: string[] | null; translations?: In<LessonText> }
export interface Question { id?: string; prompt: string; options: string[]; correctIndex: number; explanation?: string | null; translations?: In<QuestionText> }
/** GET and PATCH /api/platform/training-modules/[id]. */
export interface Module {
  id: string; slug: string | null; title: string; summary: string | null; category: string; audience: Learner; heroImageUrl: string | null; durationMin: number; order: number; isRequired: boolean; isActive: boolean; blocksShift: boolean;
  passMarkPct: number; maxAttempts: number | null; retakeCooldownMin: number; dueDays: number; version: number; versionPublishedAt: string; translations: In<{ title?: string; summary?: string }>; lessons: Lesson[]; questions: Question[]; convertedFromLegacy: boolean;
}

// ── The form ────────────────────────────────────────────────────────────────
/** `kept`: the translations as they came; the app changes Hindi only, as the website does. */
export interface LessonDraft { key: string; id?: string; kind: Kind; title: string; body: string; media: string; items: string; hiTitle: string; hiBody: string; hiItems: string; kept: In<LessonText> }
export interface QuestionDraft { key: string; id?: string; prompt: string; options: string[]; correct: number; explanation: string; hiPrompt: string; hiOptions: string[]; hiExplanation: string; kept: In<QuestionText> }
export interface ModuleDraft {
  title: string; summary: string; audience: Learner; category: string; hero: string; minutes: string; order: string; pass: string; attempts: string; wait: string; due: string; required: boolean; blocksShift: boolean;
  hiTitle: string; hiSummary: string; lessons: LessonDraft[]; questions: QuestionDraft[];
}
export function moduleDraft(m: Module): ModuleDraft {
  return {
    title: m.title, summary: m.summary ?? '', audience: m.audience, category: m.category, hero: m.heroImageUrl ?? '', minutes: String(m.durationMin), order: String(m.order), pass: String(m.passMarkPct), attempts: m.maxAttempts === null ? '' : String(m.maxAttempts),
    wait: String(m.retakeCooldownMin), due: String(m.dueDays), required: m.isRequired, blocksShift: m.blocksShift, hiTitle: m.translations?.hi?.title ?? '', hiSummary: m.translations?.hi?.summary ?? '',
    lessons: m.lessons.map((l, i) => ({
      key: l.id ?? `l${i}`, id: l.id, kind: l.kind, title: l.title, body: l.body, media: l.mediaUrl ?? '', items: (l.checklistItems ?? []).join('\n'),
      hiTitle: l.translations?.hi?.title ?? '', hiBody: l.translations?.hi?.body ?? '', hiItems: (l.translations?.hi?.checklistItems ?? []).join('\n'), kept: l.translations,
    })),
    questions: m.questions.map((q, i) => ({
      key: q.id ?? `q${i}`, id: q.id, prompt: q.prompt, options: q.options, correct: q.correctIndex, explanation: q.explanation ?? '',
      hiPrompt: q.translations?.hi?.prompt ?? '', hiOptions: q.options.map((_, n) => q.translations?.hi?.options?.[n] ?? ''), hiExplanation: q.translations?.hi?.explanation ?? '', kept: q.translations,
    })),
  };
}
export const newLesson = (key: string, kind: Kind): LessonDraft => ({ key, kind, title: '', body: '', media: '', items: '', hiTitle: '', hiBody: '', hiItems: '', kept: {} });
export const newQuestion = (key: string): QuestionDraft => ({ key, prompt: '', options: ['', '', ''], correct: 0, explanation: '', hiPrompt: '', hiOptions: ['', '', ''], hiExplanation: '', kept: {} });
/** Takes an answer away; the right answer stays the same one. When it was the one taken away, the first is right. */
export const withoutOption = (q: QuestionDraft, at: number): QuestionDraft => ({
  ...q, options: q.options.filter((_, i) => i !== at), hiOptions: q.hiOptions.filter((_, i) => i !== at), correct: q.correct === at ? 0 : q.correct > at ? q.correct - 1 : q.correct,
});

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
const whole = (s: string, otherwise: number) => (/^\d+$/.test(s.trim()) ? Number(s) : otherwise);
const LIMITS: [keyof ModuleDraft & ('minutes' | 'order' | 'pass' | 'attempts' | 'wait' | 'due'), number, number, string][] = [
  ['minutes', 1, 600, 'It takes 1 to 600 minutes.'], ['order', 0, 9999, 'The place in the list is 0 to 9999.'], ['pass', 0, 100, 'The pass mark is 0 to 100%.'], ['attempts', 1, 50, 'The tries are 1 to 50, or empty for no limit.'],
  ['wait', 0, 10_080, 'The wait between tries is 0 to 10080 minutes.'], ['due', 0, 365, 'The days to finish are 0 to 365.'],
];
export function lessonProblem(l: LessonDraft): string | null {
  if (!l.title.trim()) return 'The lesson needs a title.';
  if (l.kind === 'IMAGE' && !l.media.trim()) return 'Add the picture.';
  if (l.kind === 'VIDEO' && !/^(https?:\/\/|\/)/.test(l.media.trim())) return 'Add the video, or its address.';
  if (l.kind === 'CHECKLIST' && !lines(l.items).length) return 'Add at least one line to the checklist.';
  if (lines(l.items).length > 40 || lines(l.items).some((x) => x.length > 300)) return 'A checklist has at most 40 lines of 300 letters.';
  return null;
}
export function questionProblem(q: QuestionDraft): string | null {
  const o = q.options.map((x) => x.trim());
  if (q.prompt.trim().length < 3) return 'Write the question.';
  if (o.length < 2 || o.length > 6 || o.some((x) => !x)) return 'A question needs 2 to 6 answers, and none may be empty.';
  if (new Set(o).size !== o.length) return 'Two answers are the same.';
  return null;
}
export function moduleProblem(d: ModuleDraft, live: boolean): string | null {
  if (d.title.trim().length < 2) return 'The module needs a title.';
  for (const [k, min, max, text] of LIMITS) if (d[k].trim() && !(whole(d[k], -1) >= min && whole(d[k], -1) <= max)) return text;
  if (live && !d.lessons.length) return 'Add at least one lesson before it is published.';
  for (const [i, l] of d.lessons.entries()) { const p = lessonProblem(l); if (p) return `Lesson ${i + 1}: ${p}`; }
  for (const [i, q] of d.questions.entries()) { const p = questionProblem(q); if (p) return `Question ${i + 1}: ${p}`; }
  return null;
}
/** What is sent to save a module. Translations into other languages than Hindi go back as they came. */
export function moduleBody(d: ModuleDraft, saved: Pick<Module, 'translations'>, isActive: boolean, bumpVersion: boolean) {
  const or = (s: string) => s.trim() || undefined;
  return {
    title: d.title.trim(), summary: d.summary.trim() || null, audience: d.audience, category: d.category, heroImageUrl: d.hero.trim() || null, durationMin: whole(d.minutes, 10), order: whole(d.order, 0), isRequired: d.required, isActive,
    blocksShift: d.audience === 'RIDER' && d.blocksShift, passMarkPct: whole(d.pass, 80), maxAttempts: d.attempts.trim() ? whole(d.attempts, 3) : null, retakeCooldownMin: whole(d.wait, 0), dueDays: whole(d.due, 7),
    translations: { ...saved.translations, hi: { title: or(d.hiTitle), summary: or(d.hiSummary) } },
    lessons: d.lessons.map((l) => ({
      id: l.id, kind: l.kind, title: l.title.trim(), body: l.body, mediaUrl: l.kind === 'IMAGE' || l.kind === 'VIDEO' ? l.media.trim() || null : null, checklistItems: l.kind === 'CHECKLIST' ? lines(l.items) : undefined,
      translations: { ...l.kept, hi: { title: or(l.hiTitle), body: or(l.hiBody), checklistItems: lines(l.hiItems).length ? lines(l.hiItems) : undefined } },
    })),
    questions: d.questions.map((q) => ({
      id: q.id, prompt: q.prompt.trim(), options: q.options.map((x) => x.trim()), correctIndex: q.correct, explanation: q.explanation.trim() || null,
      translations: { ...q.kept, hi: { prompt: or(q.hiPrompt), options: q.hiOptions.some((x) => x.trim()) ? q.hiOptions.map((x) => x.trim()) : undefined, explanation: or(q.hiExplanation) } },
    })),
    bumpVersion,
  };
}

// ── As learners see it ──────────────────────────────────────────────────────
export const LANG_NAME: Record<string, string> = { en: 'English', hi: 'हिन्दी', te: 'తెలుగు' };
export const languagesOf = (m: Module) => ['en', ...['hi', 'te'].filter((l) => m.translations?.[l]?.title?.trim())];
const same = (t: string[] | undefined, base: string[]) => (t && t.length === base.length && t.every((x) => x.trim()) && t.length ? t : base);
/** Every text that has no translation stays in English. */
export function asLearner(m: Module, lang: string) {
  const t = m.translations?.[lang];
  return {
    title: t?.title?.trim() || m.title, summary: t?.summary?.trim() || m.summary,
    lessons: m.lessons.map((l) => { const x = l.translations?.[lang]; return { kind: l.kind, mediaUrl: l.mediaUrl, title: x?.title?.trim() || l.title, body: x?.body?.trim() ? x.body : l.body, items: same(x?.checklistItems, l.checklistItems ?? []) }; }),
    questions: m.questions.map((q) => { const x = q.translations?.[lang]; return { prompt: x?.prompt?.trim() || q.prompt, options: same(x?.options, q.options), correct: q.correctIndex, explanation: x?.explanation?.trim() || q.explanation || null }; }),
  };
}
export function grade(correct: number[], answers: (number | undefined)[], passMark: number): { right: number; pct: number; passed: boolean } {
  const right = correct.filter((c, i) => answers[i] === c).length;
  const pct = correct.length ? Math.round((right / correct.length) * 100) : 100;
  return { right, pct, passed: pct >= passMark };
}

// ── Who has finished ────────────────────────────────────────────────────────
export type CellState = 'CERTIFIED' | 'QUIZ_READY' | 'IN_PROGRESS' | 'NOT_STARTED' | 'RECERT_REQUIRED' | 'NOT_ASSIGNED';
export const CELL: Record<CellState, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  CERTIFIED: { label: 'Certified', tone: 'success' }, QUIZ_READY: { label: 'Quiz pending', tone: 'warning' }, IN_PROGRESS: { label: 'In progress', tone: 'warning' }, NOT_STARTED: { label: 'Not started', tone: 'neutral' },
  RECERT_REQUIRED: { label: 'Certify again', tone: 'danger' }, NOT_ASSIGNED: { label: '—', tone: 'neutral' },
};
export interface Report {
  learners: { userId: string; name: string; phone: string | null; restaurant: string | null; audience: Learner; requiredCertified: number; requiredTotal: number; overdue: number; cells: Record<string, { state: CellState; overdue: boolean; bestScorePct: number | null; attempts: number; certifiedAt: string | null; certVersion: number | null }> }[];
  modules: { id: string; title: string; audience: Learner; version: number; isRequired: boolean; certified: number; learners: number; passRatePct: number | null; attempts: number; avgScorePct: number | null; overdue: number }[];
}
/** Who is late first, then who has done the least. */
export const byNeed = (rows: Report['learners']) => [...rows].sort((a, b) => b.overdue - a.overdue || a.requiredCertified / (a.requiredTotal || 1) - b.requiredCertified / (b.requiredTotal || 1));
