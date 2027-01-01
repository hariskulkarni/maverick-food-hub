/** The menu screens: what is offered to whom, and that every control has a name a screen reader can say. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));
// The real dialog renders into a portal, which static markup leaves out.
vi.mock('@/components/ui/dialog', () => {
  const Pass = ({ children }: any) => createElement('div', null, children);
  return { Dialog: Pass, DialogContent: Pass, DialogHeader: Pass, DialogTitle: Pass };
});
vi.mock('@/components/ui/select', () => {
  const Pass = ({ children }: any) => createElement('div', null, children);
  return {
    Select: ({ value, children }: any) => createElement('div', { 'data-value': value }, children),
    SelectTrigger: ({ id }: any) => createElement('button', { id }), SelectContent: Pass, SelectItem: Pass, SelectValue: Pass,
  };
});

import { AddonsDialog } from '@/app/admin/menu/addons-dialog';
import { CategoriesEditor } from '@/app/admin/menu/categories-editor';
import { ChangeList } from '@/app/admin/menu/change-list';
import { ReviewBody } from '@/app/admin/menu/import-review';
import { ImportFlow } from '@/app/admin/menu/import-flow';
import { ItemDialog, MenuManager, newItem } from '@/app/admin/menu/menu-manager';

const categories = [{ id: 'c1', name: 'Starters', slug: 's', sortOrder: 1, isActive: true }, { id: 'c2', name: 'Mains', slug: 'm', sortOrder: 2, isActive: true }];
const items = [{ id: 'i1', name: 'Samosa', categoryId: 'c1', price: 20, isAvailable: true, isVeg: true, prepTimeMin: 10 }];
const render = (type: any, props: object) => renderToStaticMarkup(createElement(type, props));
const manager = (over: object = {}) => render(MenuManager, { branchId: 'b1', categories, items, ...over });

it('"New item" starts in the category being viewed', () => {
  const open = (category: string | null) => render(ItemDialog, { item: newItem('b1', category), categories, onClose: () => {} });
  expect(open('c2')).toContain('data-value="c2"');
  expect(open(null)).toContain('data-value="c1"');
});

it('a new dish has no mark until its name or a person decides, and a wrong green mark is warned about', () => {
  const open = (item: object) => render(ItemDialog, { item: { ...newItem('b1', 'c1'), ...item }, categories, onClose: () => {} });
  expect(open({ name: 'Samosa' })).not.toMatch(/aria-pressed="true"[^>]*>(Veg|Non-veg)</);
  expect(open({ name: 'Samosa' })).toContain('Choose veg or non-veg.');
  expect(open({ name: 'Egg Roll' })).toMatch(/aria-pressed="true"[^>]*>Non-veg</);
  expect(open({ name: 'Egg Roll', isVeg: true })).toContain('The name says meat, fish or egg.');
});

it('the menu lists dishes that may carry the wrong mark; a category alone does not tick them', () => {
  expect(manager()).not.toContain('wrong mark');
  const dish = (id: string, name: string, categoryId: string) => ({ ...items[0], id, name, categoryId });
  const html = manager({ categories: [...categories, { id: 'c3', name: 'Chicken', slug: 'k' }], items: [...items, dish('i2', 'Apollo Fish', 'c1'), dish('i3', 'House Special', 'c3'), dish('i4', 'Eggless Cake', 'c2')] });
  expect(html).toContain('2 dishes may carry the wrong mark');
  expect(html).toContain('Mark 1 item non-veg');
});

it('import is offered, except while Novaryq is the menu master', () => {
  for (const text of ['Upload a menu', 'Download the menu', 'Add many photos', 'Add-ons for many dishes', 'Copy to other outlets', 'History and undo', '> Import<', 'aria-label="Duplicate Samosa"']) expect(manager()).toContain(text);
  const novaryq = manager({ novaryq: { lockedIds: [], manageUrl: null, allowPriceOverride: false } });
  expect(novaryq).not.toContain('Upload a menu');
  expect(novaryq).not.toContain('> Import<');
  expect(novaryq).toContain('History and undo');
});

it('import opened from a category goes there and offers its template', () => {
  const html = render(ImportFlow, { branchId: 'b1', categories, initialCategoryId: 'c2', onSaved: () => {} });
  expect(html).toContain('data-value="c2"');
  expect(html).toContain('Every dish goes to Mains.');
  expect(html).toContain('/api/admin/menu/export?categories=c2&amp;branchId=b1&amp;blank=1');
  expect(render(ImportFlow, { categories, onSaved: () => {} })).toContain('data-value="file"');
});

it('categories can be ordered without dragging, and every icon button has a name', () => {
  const html = render(CategoriesEditor, { branchId: 'b1', categories, counts: { c1: 1 }, onEditItems: () => {}, onAddItems: () => {} });
  expect(html).toContain('aria-label="Move Mains up"');
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Move Starters up"|aria-label="Move Starters up"[^>]*disabled=""/);
  for (const [, tag, inner] of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) if (!/(?:^|>)\s*[^<\s]/.test(inner!)) expect(tag).toContain('aria-label=');
});

describe('list of changes', () => {
  it('counts each group, shows old and new values, and warns about later edits', () => {
    const html = render(ChangeList, {
      entries: [{ id: 'i1', type: 'item', kind: 'changed', category: 'Starters', name: 'Samosa', lines: [{ label: 'Price', from: '₹20.00', to: '₹25.00' }], edited: true }],
      problems: [{ row: 4, category: 'Mains', name: 'Egg Roll', reasons: ['Veg must be Veg or Non-Veg, not "Egg"'] }], unchanged: [{ category: 'Mains', name: 'Dal' }],
    });
    for (const text of ['Problems (1)', 'Changed (1)', 'Unchanged (1)', 'Row 4', '₹20.00', '₹25.00', 'Changed again since', 'role="status"']) expect(html).toContain(text);
    expect(html).not.toContain('Dal'); // only counted until asked for
  });
});

it('an import shows its branch, asks before it saves, and keeps Save off until every choice is made', () => {
  const question = (key: string, name: string) => ({ key, kind: 'dish', rows: [3], name, category: 'Starters', options: [{ kind: 'use', value: 'i1', name: 'Samosa' }, { kind: 'new', value: 'new' }, { kind: 'skip', value: 'skip' }] });
  const preview = {
    entries: [{ id: 'n', type: 'item', kind: 'new', category: 'Starters', name: 'Kachori', lines: [], row: 2, why: 'new' }], unchanged: [], left: [], problems: [], photoHosts: [], off: 0, into: null, categoryIgnored: false, check: '',
    questions: [question('d:1', 'Samossa'), question('d:2', 'Somosa')], categories: [{ id: 'c1', name: 'Starters' }], branch: { id: 'b1', name: 'MG Road' },
    places: [{ key: '=c1', id: 'c1', toName: 'Starters', isNew: false, added: 1, changed: 0, same: 0 }],
  };
  const show = (answers: Record<string, string>) => render(ReviewBody, { preview, chosen: (q: any) => answers[q.key], onChoose: () => {}, busy: false, waiting: false, agreed: false, onAgree: () => {}, onSave: () => {} });
  const open = show({ 'd:1': 'i1' });
  for (const text of ['MG Road', 'Samossa', 'Use mine for all', 'Leave out', 'New: 1', 'Row 2', '1 choice left before you can save', 'aria-pressed="true"']) expect(open).toContain(text);
  expect(open).toMatch(/<button[^>]*disabled=""[^>]*>1 choice left/);
  expect(show({ 'd:1': 'i1', 'd:2': 'new' })).toMatch(/<button(?![^>]*disabled="")[^>]*>Save 1 change</);
});

it('the add-ons window opens with the chosen dishes ticked, whole categories first', () => {
  const html = render(AddonsDialog, { branchId: 'b1', categories, items, initialItemIds: ['i1'], onClose: () => {} });
  expect(html).toContain('aria-label="All dishes in Starters"');
  expect(html).toContain('1 of 1');
  expect(html).not.toContain('All dishes in Mains'); // no dishes, nothing to tick
  expect(html).toContain('Give the group a name.');
});
