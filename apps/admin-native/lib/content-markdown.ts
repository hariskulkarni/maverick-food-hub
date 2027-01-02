/**
 * The two small markdown forms of the website as blocks to draw: help articles (apps/web: lib/help-markdown.ts) and training
 * lessons (apps/web: lib/training-markdown.ts). tests/unit/admin-app-content.test.ts compares both with the website.
 */
export type Inline =
  | { t: 'text'; v: string }
  | { t: 'bold'; v: string }
  | { t: 'italic'; v: string }
  | { t: 'code'; v: string }
  | { t: 'link'; v: string; href: string };

export type Block =
  | { type: 'h2' | 'h3' | 'p' | 'note'; inline: Inline[] }
  | { type: 'ul' | 'ol'; items: Inline[][] }
  | { type: 'img'; src: string; alt: string };

const SAFE_HREF = /^(https?:\/\/|\/(?!\/)|mailto:|tel:|help:[a-z0-9-]+$)/i;

export function safeHref(href: string): string | null {
  const h = href.trim();
  return SAFE_HREF.test(h) ? h : null;
}

const INLINE_RE = /\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of src.matchAll(INLINE_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ t: 'text', v: src.slice(last, idx) });
    if (m[1] !== undefined) out.push({ t: 'bold', v: m[1] });
    else if (m[2] !== undefined) out.push({ t: 'italic', v: m[2] });
    else if (m[3] !== undefined) out.push({ t: 'code', v: m[3] });
    else {
      const href = safeHref(m[5]!);
      out.push(href ? { t: 'link', v: m[4]!, href } : { t: 'text', v: m[4]! });
    }
    last = idx + m[0].length;
  }
  if (last < src.length) out.push({ t: 'text', v: src.slice(last) });
  return out;
}

export function parseHelpMarkdown(md: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: { type: 'ul' | 'ol'; items: Inline[][] } | null = null;

  const flushPara = () => {
    if (para.length) blocks.push({ type: 'p', inline: parseInline(para.join(' ')) });
    para = [];
  };
  const flushList = () => {
    if (list) blocks.push(list);
    list = null;
  };

  for (const raw of md.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) {
      flushPara();
      flushList();
      continue;
    }
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^!\[([^\]]*)\]\((\/[^)\s]+)\)$/)) && safeHref(m[2]!)) {
      flushPara();
      flushList();
      blocks.push({ type: 'img', src: m[2]!, alt: m[1]! });
    } else if ((m = line.match(/^(#{1,3})\s+(.*)$/))) {
      flushPara();
      flushList();
      blocks.push({ type: m[1]!.length === 3 ? 'h3' : 'h2', inline: parseInline(m[2]!) });
    } else if ((m = line.match(/^>\s?(.*)$/))) {
      flushPara();
      flushList();
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === 'note') prev.inline.push({ t: 'text', v: ' ' }, ...parseInline(m[1]!));
      else blocks.push({ type: 'note', inline: parseInline(m[1]!) });
    } else if ((m = line.match(/^[-*]\s+(.*)$/)) || (m = line.match(/^\d+[.)]\s+(.*)$/))) {
      flushPara();
      const type = /^\d/.test(line) ? 'ol' : 'ul';
      if (!list || list.type !== type) {
        flushList();
        list = { type, items: [] };
      }
      list.items.push(parseInline(m[1]!));
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara();
  flushList();
  return blocks;
}

// ── Training lessons ────────────────────────────────────────────────────────
const SAFE_URL = /^https?:\/\//i;

function isSafeUrl(url: string): boolean {
  return SAFE_URL.test(url.trim());
}

function parseLessonInline(text: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ t: 'text', v: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ t: 'bold', v: m[1] });
    else if (m[2] !== undefined) out.push({ t: 'italic', v: m[2] });
    else if (m[3] !== undefined) {
      const href = m[4]!;
      out.push(isSafeUrl(href) ? { t: 'link', v: m[3], href } : { t: 'text', v: m[3] });
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push({ t: 'text', v: text.slice(last) });
  return out;
}

export function parseLesson(src: string): Block[] {
  const lines = (src ?? '').replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: Inline[][] } | null = null;

  const flushPara = () => {
    if (para.length) {
      blocks.push({ type: 'p', inline: parseLessonInline(para.join(' ')) });
      para = [];
    }
  };
  const flushList = () => {
    if (list) {
      blocks.push({ type: list.ordered ? 'ol' : 'ul', items: list.items });
      list = null;
    }
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushPara();
      flushList();
      continue;
    }
    const h = /^(#{2,3})\s+(.+)$/.exec(line);
    const img = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(line);
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    const num = /^\d+[.)]\s+(.+)$/.exec(line);
    if (h) {
      flushPara();
      flushList();
      blocks.push({ type: h[1]!.length === 2 ? 'h2' : 'h3', inline: [{ t: 'text', v: h[2]!.trim() }] });
    } else if (img) {
      flushPara();
      flushList();
      if (isSafeUrl(img[2]!) || /^\/[^/\\]/.test(img[2]!)) blocks.push({ type: 'img', src: img[2]!, alt: img[1]! });
    } else if (bullet || num) {
      flushPara();
      const ordered = !!num;
      const text = (bullet ?? num)![1]!;
      if (list && list.ordered !== ordered) flushList();
      if (!list) list = { ordered, items: [] };
      list.items.push(parseLessonInline(text));
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara();
  flushList();
  return blocks;
}

// ── Writing ─────────────────────────────────────────────────────────────────
export interface Range { start: number; end: number }
export type Mark = 'bold' | 'italic' | 'code' | 'h2' | 'h3' | 'ul' | 'ol' | 'note';
const AROUND: Partial<Record<Mark, string>> = { bold: '**', italic: '*', code: '`' };
const BEFORE: Partial<Record<Mark, string>> = { h2: '## ', h3: '### ', ul: '- ', ol: '1. ', note: '> ' };
const ANY_MARK = /^(#{1,3}\s+|>\s?|[-*]\s+|\d+[.)]\s+)/;
/** Puts a mark around the chosen words, or before each chosen line. The same mark again takes it away. */
export function withMark(text: string, at: Range, mark: Mark): { text: string; at: Range } {
  const sign = AROUND[mark];
  if (sign) {
    const n = sign.length;
    const words = text.slice(at.start, at.end);
    const has = text.slice(at.start - n, at.start) === sign && text.slice(at.end, at.end + n) === sign && (mark !== 'italic' || text[at.start - 2] !== '*');
    return has ? { text: text.slice(0, at.start - n) + words + text.slice(at.end + n), at: { start: at.start - n, end: at.end - n } }
      : { text: text.slice(0, at.start) + sign + words + sign + text.slice(at.end), at: { start: at.start + n, end: at.end + n } };
  }
  const start = at.start === 0 ? 0 : text.lastIndexOf('\n', at.start - 1) + 1;
  const stop = text.indexOf('\n', at.end);
  const end = stop < 0 ? text.length : stop;
  const lines = text.slice(start, end).split('\n');
  const same = (l: string) => (mark === 'ol' ? /^\d+[.)]\s/.test(l) : l.startsWith(BEFORE[mark]!));
  const off = lines.every(same);
  const next = lines.map((l, i) => (off ? '' : mark === 'ol' ? `${i + 1}. ` : BEFORE[mark]!) + l.replace(ANY_MARK, '')).join('\n');
  const to = start + next.length;
  return { text: text.slice(0, start) + next + text.slice(end), at: at.start === at.end ? { start: to, end: to } : { start, end: to } };
}
/** Puts a link in the place of the chosen words. */
export function withLink(text: string, at: Range, words: string, href: string): { text: string; at: Range } {
  const link = `[${words}](${href})`;
  const to = at.start + link.length;
  return { text: text.slice(0, at.start) + link + text.slice(at.end), at: { start: to, end: to } };
}
