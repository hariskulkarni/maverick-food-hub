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
  /** Only one fixed word. */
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

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const blank = (v: unknown): v is string => typeof v === 'string' && v !== '' && !v.trim();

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
  private patterns: Pattern[] = [];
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
        single: (key.replace(/\{\d+\}/g, ' ').match(/[A-Za-z]+/g) ?? []).length <= 1,
      };
      const first = (parts[at] as string).trim();
      this.byText.set(first, [...(this.byText.get(first) ?? []), pattern].sort((a, b) => b.parts.length - a.parts.length));
      this.patterns.push(pattern);
    }
    // The most specific pattern first.
    const size = (p: Pattern) => p.parts.reduce<number>((n, x) => n + (typeof x === 'string' ? x.length : 0), 0);
    this.patterns.sort((a, b) => size(b) - size(a));
    this.memo.clear();
  }

  text(source: string): string {
    if (!/[A-Za-z]{2}/.test(source)) return source;
    const known = this.memo.get(source);
    if (known !== undefined) return known;
    const s = source.trim();
    const hit = this.exact.get(s) ?? this.match(s);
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
    for (const p of this.patterns) {
      const m = p.re.exec(s);
      if (!m) continue;
      const values = new Map<number, string>();
      p.parts.filter((x) => typeof x === 'number').forEach((slot, i) => values.set(slot, m[i + 1] ?? ''));
      // "{0} off" also fits an offer someone named "Weekend 20% off": with one fixed word, take only short values.
      if (p.single && [...values.values()].some((v) => /\S\s+\S/.test(v) && this.slot(v) === v)) continue;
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
    if (!Array.isArray(children)) return children;
    // {' '} is its own child: join it to the text beside it, as the key has it.
    const list: unknown[] = [];
    for (const c of children) {
      const prev = list[list.length - 1];
      if (typeof c === 'string' && typeof prev === 'string' && (blank(c) || blank(prev))) list[list.length - 1] = prev + c;
      else list.push(c);
    }
    let changed = false;
    const out: unknown[] = [];
    for (let i = 0; i < list.length; ) {
      const hit = this.window(list, i);
      if (hit) {
        out.push(...hit.out);
        i += hit.length;
        changed = true;
        continue;
      }
      const c = list[i++];
      const t = typeof c === 'string' ? this.text(c) : c;
      changed ||= t !== c;
      out.push(t);
    }
    return changed ? out : children;
  }

  /** A pattern that covers list[start …]: its texts must be there exactly, its slots take one child each. */
  private window(list: unknown[], start: number) {
    for (let at = 0; at < 3 && start + at < list.length; at++) {
      const c = list[start + at];
      if (typeof c !== 'string') continue;
      for (const { parts, out, at: want } of this.byText.get(c.trim()) ?? []) {
        if (want !== at || start + parts.length > list.length) continue;
        const last = parts.length - 1;
        const fits = parts.every((p, i) => {
          if (typeof p === 'number') return true;
          let v = list[start + i];
          if (typeof v !== 'string') return false;
          if (i === 0) v = (v as string).trimStart();
          if (i === last) v = (v as string).trimEnd();
          return v === p;
        });
        if (!fits) continue;
        const values = new Map<number, unknown>();
        parts.forEach((p, i) => typeof p === 'number' && values.set(p, list[start + i]));
        const head = list[start];
        const tail = list[start + last];
        const lead = typeof parts[0] === 'string' ? /^\s*/.exec(head as string)![0] : '';
        const trail = typeof parts[last] === 'string' ? /\s*$/.exec(tail as string)![0] : '';
        const filled = out.map((o) => {
          const v = typeof o === 'string' ? undefined : values.get(o.slot);
          return fill(o, typeof v === 'string' ? this.slot(v) : v);
        });
        return { out: [...(lead ? [lead] : []), ...filled, ...(trail ? [trail] : [])], length: parts.length };
      }
    }
    return undefined;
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
