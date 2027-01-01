/** Tables and freebies: the edit form is a fresh one per opening, so it cannot keep the values of the row before. */
import { describe, expect, it, vi } from 'vitest';
import { hooks, mount } from '../helpers/mini-render';

vi.mock('react', async (load) => ({ ...(await load<object>()), ...hooks }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));

import { TablesClient } from '@/app/admin/tables/tables-client';
import { FreebiesClient } from '@/app/admin/freebies/freebies-client';

const tables = ['t1', 't2'].map((id) => ({ id, name: id, capacity: 2, sortOrder: 0, isActive: true }));
const rules = ['t1', 't2'].map((id) => ({ id, name: id, menuItemId: 'm1', itemName: 'Kheer', minOrderAmount: 399, stock: 5, totalGranted: 0, isActive: true, sortOrder: 0 }));

describe.each([
  ['TableDialog', () => mount(TablesClient, { dineInEnabled: true, branches: [{ id: 'b1', name: 'Main' }], initialTables: tables }), 2],
  ['FreebieDialog', () => mount(FreebiesClient, { allowFreebies: true, initialRules: rules, menuItems: [{ id: 'm1', name: 'Kheer', isAvailable: true }] }), 4],
] as const)('%s', (name, open, buttonsPerRow) => {
  it('is unmounted between rows and after saving', () => {
    const page = open();
    const forms = () => page.all((_, type) => typeof type === 'function' && type.name === name).map((e) => e.props);
    // The small buttons of a row are Edit, Deactivate (tables) or +10, Edit, Pause, Delete (freebies).
    const edit = (row: number) => page.all((p) => p.size === 'sm')[row * buttonsPerRow + (buttonsPerRow === 4 ? 1 : 0)]!.props.onClick();
    expect(forms()).toHaveLength(0);
    edit(0);
    expect(forms().map((p) => p.editing.id)).toEqual(['t1']);
    forms()[0]!.onDone();
    expect(forms()).toHaveLength(0);
    edit(1);
    expect(forms().map((p) => p.editing.id)).toEqual(['t2']);
  });
});
