/**
 * Runs one function component without a browser: hooks keep their state, and the
 * test calls the handlers it finds in the output. Child components are not run.
 * Use with: vi.mock('react', async (load) => ({ ...(await load<object>()), ...hooks }))
 */
import type { ReactElement } from 'react';

type Props = Record<string, any>;
type Cell = { value?: any; deps?: unknown[]; cleanup?: void | (() => void) };
interface Mounted { cells: Cell[]; at: number; dirty: boolean; effects: (() => void)[] }
/** The component being rendered. */
let now: Mounted;

const same = (a?: unknown[], b?: unknown[]) => !!a && !!b && b.every((d, i) => Object.is(d, a[i]));
const next = (init: () => Cell): Cell => (now.cells[now.at++] ??= init()) as Cell;

export const hooks = {
  useId: () => next(() => ({ value: `id${now.at}` })).value,
  useRef: (value: unknown) => next(() => ({ value: { current: value } })).value,
  useState(init: unknown) {
    const mine = now;
    const cell = next(() => ({ value: typeof init === 'function' ? init() : init }));
    return [cell.value, (v: unknown) => {
      const value = typeof v === 'function' ? v(cell.value) : v;
      if (!Object.is(value, cell.value)) { cell.value = value; mine.dirty = true; }
    }];
  },
  useMemo(make: () => unknown, deps?: unknown[]) {
    const cell = next(() => ({}));
    if (!same(cell.deps, deps)) { cell.deps = deps ?? []; cell.value = make(); }
    return cell.value;
  },
  useCallback: (fn: unknown, deps?: unknown[]): unknown => hooks.useMemo(() => fn, deps),
  useEffect(run: () => void | (() => void), deps?: unknown[]) {
    const cell = next(() => ({}));
    if (same(cell.deps, deps)) return;
    cell.deps = deps ?? [];
    now.effects.push(() => { cell.cleanup?.(); cell.cleanup = run(); });
  }
};

export function mount(component: (p: any) => unknown, props: Props) {
  const mine: Mounted = { cells: [], at: 0, dirty: true, effects: [] };
  let tree: unknown;
  function flush() {
    for (let i = 0; mine.dirty; i++) {
      if (i > 50) throw new Error('renders without end');
      mine.dirty = false;
      mine.at = 0;
      mine.effects = [];
      now = mine;
      tree = component(props);
      mine.effects.forEach((run) => run());
    }
  }
  function* walk(node: unknown): Generator<ReactElement<Props>> {
    if (Array.isArray(node)) for (const n of node) yield* walk(n);
    else if (node && typeof node === 'object' && 'props' in node) {
      yield node as ReactElement<Props>;
      yield* walk((node as ReactElement<Props>).props.children);
    }
  }
  const text = (node: unknown): string =>
    Array.isArray(node) ? node.map(text).join('')
      : node && typeof node === 'object' && 'props' in node ? text((node as ReactElement<Props>).props.children)
        : typeof node === 'string' || typeof node === 'number' ? String(node) : '';
  flush();
  return {
    all: (match: (p: Props, type: unknown) => boolean) => { flush(); return [...walk(tree)].filter((e) => match(e.props, e.type)); },
    one(match: (p: Props, type: unknown) => boolean): Props {
      const found = this.all(match);
      if (found.length !== 1) throw new Error(`${found.length} matches`);
      return found[0]!.props;
    },
    text: () => { flush(); return text(tree); },
    textOf: (p: Props) => text(p.children)
  };
}
