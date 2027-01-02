/** Merging a category, and deleting one that still has dishes, are the same change: its dishes move first. */
import { useState } from 'react';
import { Button, Sheet, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { saidBy } from '@/lib/menu';
import { dishCount, type Category, type Menu } from '@/lib/menu-rules';
import { Note, Pick, Segments } from './parts';

export function MergeSheet({ open, menu, category: x, dishes, onClose, onDone }: { open: 'merge' | 'delete' | null; menu: Menu; category: Category; dishes: number; onClose: () => void; onDone: (moved: number) => void }) {
  const [into, setInto] = useState<string | null>(null);
  const [same, setSame] = useState<{ name: string; newName: string }[] | null>(null);
  const [sameName, setSameName] = useState<'keep' | 'off'>('keep');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const others = menu.categories.filter((o) => o.id !== x.id);
  const send = async <T,>(json: object) => {
    setBusy(true);
    setFailed(null);
    try { return await api<T>(`/api/admin/menu/categories/${x.id}/merge`, { json: { branchId: menu.branchId, ...json } }); } catch (e) { haptic.refused(); setFailed(saidBy(e)); return null; } finally { setBusy(false); }
  };
  async function choose(intoId: string) {
    setInto(intoId);
    setSame(null);
    setSame((await send<{ same: { name: string; newName: string }[] }>({ intoId, preview: true }))?.same ?? null);
  }
  async function save() {
    const r = await send<{ count: number }>({ intoId: into, sameName });
    if (r) onDone(r.count);
  }
  return (
    <Sheet open={!!open} onClose={onClose} busy={busy} title={open === 'delete' ? `Delete the category ${x.name}` : `Merge the category ${x.name}`}>
      {others.length === 0 ? <Txt>{`This category has ${dishCount(dishes)} and is your only category. Add another category first, so its dishes have a place to go.`}</Txt> : (
        <>
          <Txt color="muted">{`Its ${dishCount(dishes)} move to the end of the category you choose. Then ${x.name} is removed. No dish is deleted.`}</Txt>
          <Pick label={open === 'delete' ? 'Where should its dishes go?' : 'Merge into'} value={into} disabled={busy} options={others.map((o) => ({ id: o.id, label: o.name, raw: true }))} onChange={(v) => void choose(v)} />
          {!!same?.length && (
            <>
              <Note>{same.length === 1 ? 'One name is in both categories. The moved dish gets a new name:' : `${same.length} names are in both categories. The moved dishes get new names:`}</Note>
              {same.slice(0, 10).map((s) => <Txt key={s.newName} v="small" translate="no">{s.newName}</Txt>)}
              {same.length > 10 && <Txt v="small" color="muted">{`and ${same.length - 10} more`}</Txt>}
              <Segments label="Dishes with the same name" value={sameName} onChange={setSameName} options={[{ id: 'keep', label: 'Keep both on the menu' }, { id: 'off', label: 'Hide the moved one from customers' }]} />
            </>
          )}
          {failed ? <Txt v="small" color="danger" accessibilityLiveRegion="polite">{failed}</Txt> : null}
          <Button title={open === 'delete' ? 'Move the dishes and delete' : 'Merge'} kind={open === 'delete' ? 'danger' : 'primary'} busy={busy} disabled={!same} onPress={() => void save()} />
        </>
      )}
    </Sheet>
  );
}
