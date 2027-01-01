'use client';
import { useMemo, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { Loader2, Plus, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { exactMoney } from '@/lib/checkout-helpers';
import { cn } from '@/lib/utils';
import { findItems, needsChoices, type DraftLine, type Menu, type MenuCombo, type MenuItem } from './draft';
import { Note, Stepper, VegMark } from './parts';

const COMBOS = 'combos';
const DISH = 'button[data-dish]:not(:disabled)';

/** Search, category chips and the dishes. "/" and the arrow keys are for staff on a computer; Enter presses the button. */
export function MenuPanel({ menu, error, lines, searchRef, onItem, onCombo, onQuantity, onRetry }: {
  menu: Menu | null;
  error: string | null;
  lines: DraftLine[];
  searchRef: Ref<HTMLInputElement>;
  onItem: (i: MenuItem) => void;
  onCombo: (c: MenuCombo) => void;
  onQuantity: (key: string, n: number) => void;
  onRetry: () => void;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);

  const typed = query.trim().toLowerCase();
  const items = useMemo(() => (menu && (typed || category !== COMBOS) ? findItems(menu, query, category) : []), [menu, query, typed, category]);
  const combos = useMemo(
    () => (menu?.combos ?? []).filter((c) => (typed ? typed.split(/\s+/).every((w) => c.name.toLowerCase().includes(w)) : !category || category === COMBOS)),
    [menu, typed, category],
  );

  if (error) {
    return (
      <Note tone="bad" role="alert" className="flex flex-wrap items-center justify-between gap-2">
        <span>The menu did not load. {error}</span>
        <Button type="button" variant="outline" className="h-11" onClick={onRetry}>Try again</Button>
      </Note>
    );
  }
  if (!menu) return <p role="status" className="flex items-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> Loading the menu…</p>;

  const dishes = () => [...(list.current?.querySelectorAll<HTMLButtonElement>(DISH) ?? [])];

  function onSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (typed) { dishes()[0]?.click(); e.currentTarget.select(); }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      dishes()[0]?.focus();
    } else if (e.key === 'Escape' && query) {
      e.preventDefault();
      setQuery('');
    }
  }

  function onListKey(e: KeyboardEvent<HTMLUListElement>) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const all = dishes();
    // From a quantity button the arrows continue from that row.
    const at = all.indexOf((e.target as HTMLElement).closest('li')?.querySelector<HTMLButtonElement>(DISH) as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    const next = all[at + (e.key === 'ArrowDown' ? 1 : -1)];
    if (next) next.focus();
    else if (e.key === 'ArrowUp') (typeof searchRef === 'object' ? searchRef?.current : null)?.focus();
  }

  const chip = (id: string | null, name: string) => (
    <button
      key={id ?? 'all'}
      type="button"
      aria-pressed={!typed && category === id}
      onClick={() => { setCategory(id); setQuery(''); }}
      className={cn('min-h-11 shrink-0 rounded-full border px-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', !typed && category === id ? 'border-primary bg-primary/10 font-semibold text-primary' : 'bg-card hover:bg-accent')}
    >
      {name}
    </button>
  );

  const row = (o: { id: string; name: string; price: number; detail: string | null; veg?: boolean; available: boolean; notServed?: string | null; add: () => void }) => {
    const mine = lines.filter((l) => (l.menuItemId ?? l.comboId) === o.id);
    const count = mine.reduce((n, l) => n + l.quantity, 0);
    // Several versions of a dish are changed in the order itself, where each one is named.
    const plain = mine.length === 1 && !mine[0].variantId && !mine[0].optionIds.length ? mine[0] : null;
    return (
      <li key={o.id} className="flex items-center gap-2 pr-2">
        <button
          type="button"
          data-dish
          disabled={!o.available}
          onClick={o.add}
          className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:hover:bg-transparent"
        >
          {o.veg !== undefined && <VegMark veg={o.veg} />}
          <span className="min-w-0 flex-1">
            <span className={cn('block break-words text-sm font-medium', !o.available && 'text-muted-foreground', !o.available && !o.notServed && 'line-through')} translate="no">{o.name}</span>
            {o.detail && <span className="line-clamp-1 text-xs text-muted-foreground">{o.detail}</span>}
          </span>
          <span className="shrink-0 text-sm tabular-nums">{o.available ? exactMoney(o.price) : <b className="block max-w-36 text-right text-muted-foreground">{o.notServed ?? 'Sold out'}</b>}</span>
          {o.available && !plain && (count > 0
            ? <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground">{count}<span className="sr-only"> in the order</span></span>
            : <Plus className="size-5 shrink-0 text-primary" aria-hidden />)}
        </button>
        {plain && <Stepper name={o.name} quantity={plain.quantity} onChange={(n) => onQuantity(plain.key, n)} />}
      </li>
    );
  };

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          ref={searchRef}
          type="search"
          autoFocus
          autoComplete="off"
          enterKeyHint="done"
          aria-label="Search dishes"
          placeholder="Search dishes"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onSearchKey}
          className="h-14 pl-12 pr-12 text-base [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button type="button" aria-label="Clear the search" onClick={() => setQuery('')} className="absolute right-1.5 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-accent">
            <X className="size-5" aria-hidden />
          </button>
        )}
      </div>
      <p className="hidden text-xs text-muted-foreground lg:block">Keys: / to search, arrows to move, Enter to add, Ctrl + Enter to continue.</p>
      <div role="group" aria-label="Categories" className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {chip(null, 'All')}
        {menu.categories.map((c) => chip(c.id, c.name))}
        {menu.combos.length > 0 && chip(COMBOS, 'Combos')}
      </div>
      {menu.branch.later && items.some((i) => i.notServed) && (
        <p className="text-sm text-muted-foreground">For a dish that is not served now, go back one step and choose a set time when it is served.</p>
      )}
      {items.length + combos.length === 0 ? (
        <p role="status" className="rounded-xl border border-dashed bg-muted/30 p-8 text-center text-sm text-muted-foreground">
          {typed ? `No dish matches “${query.trim()}”.` : 'No dishes here yet.'}
        </p>
      ) : (
        <ul ref={list} onKeyDown={onListKey} className="divide-y rounded-xl border bg-card lg:max-h-[calc(100dvh-24rem)] lg:min-h-64 lg:overflow-y-auto">
          {items.map((i) => row({
            id: i.id, name: i.name, veg: i.isVeg, available: i.isAvailable, notServed: i.notServed, add: () => onItem(i), detail: needsChoices(i) ? 'Has sizes or add-ons' : i.description ?? null,
            price: i.variants?.length ? Math.min(...i.variants.map((v) => v.price)) : i.price,
          }))}
          {combos.map((c) => row({ id: c.id, name: c.name, price: c.price, detail: c.description || 'Combo', available: c.isAvailable !== false, add: () => onCombo(c) }))}
        </ul>
      )}
    </div>
  );
}
