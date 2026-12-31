/**
 * Finds the translation of a text by its English source. No React, no DOM: the same file runs on the
 * server, in the browser and (as a copy, checked by a test) in the rider app.
 *
 * A key is the English text; every value inside it is a numbered slot: "Pay {0} now". The translation
 * may move or drop slots, and may choose by a number: "{0} {0|ఐటెమ్|ఐటెమ్‌లు}" (one | anything else).
 */
type Part = string | number;
type Out = string | { slot: number; one?: string; other?: string };
interface Pattern {
  parts: Part[];
  out: Out[];
  /** Place of the first text part, and that text trimmed: how a list of children finds the pattern. */
  at: number;
  re: RegExp;
  /** Letters of its fixed text. */
  size: number;
  /** Only one fixed word, and nothing like ":" beside it. */
  single: boolean;
}

const SLOT = /\{(\d+)\}/;
const OUT_SLOT = /\{(\d+)(?:\|([^|{}]*)\|([^|{}]*))?\}/g;

const parseKey = (key: string): Part[] =>
  key.split(SLOT).flatMap((p, i): Part[] => (i % 2 ? [Number(p)] : p ? [p] : []));

function parseOut(te: string): Out[] {
  const out: Out[] = [];
  let last = 0;
  for (const m of te.matchAll(OUT_SLOT)) {
    if (m.index > last) out.push(te.slice(last, m.index));
    out.push({ slot: Number(m[1]), one: m[2], other: m[3] });
    last = m.index + m[0].length;
  }
  if (last < te.length) out.push(te.slice(last));
  return out;
}

const WORD = /[A-Za-z]+/g;
const LETTERS = /[A-Za-z]/;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "OUT_FOR_DELIVERY", "pickup": a status or a lower-cased label inside a sentence, as the label reads on its own. */
const asLabel = (v: string) => {
  const words = /^[A-Z][A-Z_]{2,}$/.test(v) ? v.toLowerCase().replace(/_/g, ' ') : /^[a-z][a-z -]*$/.test(v) ? v : '';
  return words && words[0]!.toUpperCase() + words.slice(1);
};

/** One value for a slot: chosen by number, or the value itself. */
const fill = (o: Out, value: unknown) =>
  typeof o === 'string' ? o : o.one === undefined ? value : Number(value) === 1 ? o.one : o.other;

const DISPLAY_PROPS = ['aria-label', 'aria-description', 'aria-roledescription', 'aria-valuetext', 'alt', 'placeholder', 'accessibilityLabel', 'accessibilityHint'];
/** Only on real elements: on a component these may be data it compares or sends. */
const ELEMENT_PROPS = ['title', 'label'];
const NEVER = new Set<unknown>(['code', 'pre', 'style', 'script', 'textarea', 'kbd', 'samp']);

export class Translator {
  private exact = new Map<string, string>();
  private byText = new Map<string, Pattern[]>();
  /** The most specific first. A text tries only the patterns whose longest whole word it has, and the few without one. */
  private byWord = new Map<string, Pattern[]>();
  private memo = new Map<string, string>();

  constructor(...dictionaries: Record<string, string>[]) {
    for (const d of dictionaries) this.add(d);
  }

  add(dictionary: Record<string, string>) {
    for (const [key, te] of Object.entries(dictionary)) {
      const parts = parseKey(key);
      if (parts.every((p) => typeof p === 'string')) {
        this.exact.set(key, te);
        continue;
      }
      const at = parts.findIndex((p) => typeof p === 'string');
      if (at < 0) continue;
      const pattern: Pattern = {
        parts,
        out: parseOut(te),
        at,
        re: new RegExp(`^${parts.map((p) => (typeof p === 'string' ? escape(p) : '(.*?)')).join('')}$`, 's'),
        size: key.replace(/\{\d+\}/g, '').length,
        single: /^[^A-Za-z,:·(]*[A-Za-z]*[^A-Za-z,:·(]*$/.test(key.replace(/\{\d+\}/g, ' ')),
      };
      const first = (parts[at] as string).trim();
      this.byText.set(first, [...(this.byText.get(first) ?? []), pattern].sort((a, b) => b.parts.length - a.parts.length));
      // Whole words only: the "m" of "{0}m ago" is part of "5m".
      const words = ` ${key} `.replace(/[^\s{}]*\{\d+\}[^\s{}]*/g, ' ').match(WORD) ?? [];
      const word = words.reduce((a, b) => (b.length > a.length ? b : a), '');
      this.byWord.set(word, [...(this.byWord.get(word) ?? []), pattern]);
    }
    this.memo.clear();
  }

  text(source: string): string {
    if (!/[A-Za-z]{2}/.test(source)) return source;
    const known = this.memo.get(source);
    if (known !== undefined) return known;
    const s = source.trim();
    const hit = this.exact.get(s) ?? (s.includes('_') ? this.exact.get(asLabel(s)) : undefined) ?? this.match(s);
    const result = hit === undefined ? source : source.replace(s, () => hit);
    if (this.memo.size > 5000) this.memo.clear();
    this.memo.set(source, result);
    return result;
  }

  /** App words in a slot are translated; a dish or a person's name is not a key, so it stays. */
  private slot(v: string): string {
    return this.exact.get(v) ?? this.exact.get(asLabel(v)) ?? this.text(v);
  }

  private match(s: string): string | undefined {
    if (s.length > 1000) return undefined;
    const candidates = ['', ...new Set(s.match(WORD))].flatMap((w) => this.byWord.get(w) ?? []);
    for (const p of candidates.sort((a, b) => b.size - a.size)) {
      const m = p.re.exec(s);
      if (!m) continue;
      const values = new Map<number, string>();
      p.parts.filter((x) => typeof x === 'number').forEach((slot, i) => values.set(slot, m[i + 1] ?? ''));
      // "{0} off" also fits an offer named "Weekend 20% off", and "Test {0}" a person: with one fixed word, take only
      // numbers, codes and app words.
      if (p.single && [...values.values()].some((v) => !/^(\S*\d\S*|[a-z]{0,2})$/.test(v) && this.slot(v) === v)) continue;
      return p.out
        .map((o) => {
          const v = typeof o === 'string' ? '' : (values.get(o.slot) ?? '');
          return fill(o, this.slot(v));
        })
        .join('');
    }
    return undefined;
  }

  /** The children of one element. A list keeps its values and elements; only their order and the text change. */
  children(children: unknown): unknown {
    if (typeof children === 'string') return this.text(children);
    // No words, nothing to look up: most lists hold only elements, numbers and spaces.
    if (!Array.isArray(children) || !children.some((c) => typeof c === 'string' && LETTERS.test(c))) return children;
    let changed = false;
    const out: unknown[] = [];
    for (let i = 0; i < children.length; ) {
      const hit = this.window(children, i);
      if (hit) {
        out.push(...hit.out);
        i = hit.end;
        changed = true;
        continue;
      }
      const c: unknown = children[i++];
      const t = typeof c === 'string' ? this.text(c) : c;
      changed ||= t !== c;
      out.push(t);
    }
    return changed ? out : children;
  }

  /** A pattern that covers list[start …]: its texts must be there exactly, its slots take one child each. */
  private window(list: unknown[], start: number) {
    for (let at = 0; at < 3 && start + at < list.length; at++) {
      // One text can be several children: "Pay{' '}now" is three.
      let text = '';
      for (let i = start + at; i < Math.min(list.length, start + at + 4) && typeof list[i] === 'string'; i++) {
        text += list[i] as string;
        const whole = at === 0 && i > start ? this.exact.get(text.trim()) : undefined;
        if (whole !== undefined) return { out: [text.replace(text.trim(), () => whole)], end: i + 1 };
        for (const p of this.byText.get(text.trim()) ?? []) {
          const hit = p.at === at && this.fit(p, list, start);
          if (hit) return hit;
        }
      }
    }
    return undefined;
  }

  private fit({ parts, out }: Pattern, list: unknown[], start: number) {
    const values = new Map<number, unknown>();
    let lead = '';
    let trail = '';
    let i = start;
    for (const [n, part] of parts.entries()) {
      if (i >= list.length) return undefined;
      if (typeof part === 'number') {
        values.set(part, list[i++]);
        continue;
      }
      let text = '';
      for (;;) {
        const c = list[i];
        if (typeof c !== 'string') return undefined;
        text += c;
        i++;
        const from = n === 0 ? text.trimStart() : text;
        if ((n === parts.length - 1 ? from.trimEnd() : from) === part) {
          if (n === 0) lead = text.slice(0, text.length - from.length);
          if (n === parts.length - 1) trail = /\s*$/.exec(from)![0];
          break;
        }
        if (!part.startsWith(from) && from.trim()) return undefined;
      }
    }
    const filled = out.map((o) => {
      const v = typeof o === 'string' ? undefined : values.get(o.slot);
      return fill(o, typeof v === 'string' ? this.slot(v) : v);
    });
    return { out: [...(lead ? [lead] : []), ...filled, ...(trail ? [trail] : [])], end: i };
  }

  /** The props of one JSX element. The same object comes back when nothing changed. */
  props<P extends Record<string, unknown>>(type: unknown, props: P): P {
    if (props.translate === 'no' || NEVER.has(type)) return props;
    let next: Record<string, unknown> | undefined;
    const set = (name: string, value: unknown) => {
      if (value !== props[name]) (next ??= { ...props })[name] = value;
    };
    if (props.children !== undefined) set('children', this.children(props.children));
    for (const name of DISPLAY_PROPS) if (typeof props[name] === 'string') set(name, this.text(props[name]));
    if (typeof type === 'string')
      for (const name of ELEMENT_PROPS) if (typeof props[name] === 'string') set(name, this.text(props[name]));
    // An <option> without a value sends its text: keep sending the English one.
    if (next && type === 'option' && props.value === undefined)
      next.value = Array.isArray(props.children) ? props.children.join('') : props.children;
    return (next as P | undefined) ?? props;
  }
}
