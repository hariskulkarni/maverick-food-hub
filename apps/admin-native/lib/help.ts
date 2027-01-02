/** Help articles and training lessons: one list of blocks for both. Pure: a test of the website reads it. */
import { parseMarkdown, type InlineSpan } from './help-training-markdown';

export type ContentLang = 'en' | 'hi' | 'te';
export const CONTENT_LANGS: Record<ContentLang, string> = { en: 'English', hi: 'हिन्दी', te: 'తెలుగు' };
export const READ_IN: Record<ContentLang, string> = { en: 'Read in English', hi: 'हिंदी में पढ़ें', te: 'తెలుగులో చదవండి' };

export type Inline = { t: 'text' | 'bold' | 'italic' | 'code'; v: string } | { t: 'link'; v: string; href: string };
export type Block = { type: 'h2' | 'h3' | 'p' | 'note'; inline: Inline[] } | { type: 'ul' | 'ol'; items: Inline[][] } | { type: 'img'; src: string; alt: string };

/** A training lesson in the shape of a help article. */
export const lessonBlocks = (markdown: string): Block[] =>
  parseMarkdown(markdown).map((b): Block => {
    if (b.type === 'heading') return { type: b.level === 2 ? 'h2' : 'h3', inline: [{ t: 'text', v: b.text }] };
    if (b.type === 'paragraph') return { type: 'p', inline: b.spans as InlineSpan[] };
    if (b.type === 'image') return { type: 'img', src: b.src, alt: b.alt };
    return { type: b.ordered ? 'ol' : 'ul', items: b.items };
  });

/** The search answer marks what it found with ⟦ and ⟧. */
export const splitHighlight = (s: string): { v: string; hit: boolean }[] =>
  s.split(/⟦([^⟧]*)⟧/).map((v, i) => ({ v, hit: i % 2 === 1 })).filter((p) => p.v);

export interface Lesson { id: string; kind: 'TEXT' | 'IMAGE' | 'VIDEO' | 'CHECKLIST'; title: string; body: string; mediaUrl: string | null; checklistItems: string[] }
export interface Module {
  id: string; title: string; summary: string | null; durationMin: number; isRequired: boolean; version: number; languages: string[]; lessons: Lesson[]; completedLessonIds: string[];
  quiz: {
    questions: { id: string; prompt: string; options: string[] }[]; passMarkPct: number; maxAttempts: number | null;
    eligibility: { allowed: boolean; reason: string | null; attemptsLeft: number | null; retryAt: string | null }; lastAttempt: { scorePct: number } | null;
  } | null;
  status: { state: string; progressPct: number; lessonsDone: number; lessonsTotal: number; needsRecert: boolean; overdue: boolean; dueAt: string | null; certificateCode: string | null };
  completedAt: string | null;
}
export interface QuizResult { scorePct: number; correctCount: number; totalCount: number; passed: boolean; passMarkPct: number; questions: { questionId: string; correct: boolean; correctIndex: number | null; explanation: string | null }[] }

/** Where a module opens: the first lesson not done, then the quiz (= the number of lessons). */
export function firstStep(m: Pick<Module, 'lessons' | 'completedLessonIds' | 'quiz' | 'status'>): number {
  const open = m.lessons.findIndex((l) => !m.completedLessonIds.includes(l.id));
  return open >= 0 ? open : m.quiz && m.status.state !== 'CERTIFIED' ? m.lessons.length : 0;
}
