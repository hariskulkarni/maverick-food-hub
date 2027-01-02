/** Dishes with the green mark whose name, or category, says meat, fish or egg. One button makes the ticked ones non-veg. */
import { useState } from 'react';
import { Button, Card, Sheet, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { saidBy } from '@/lib/menu';
import { dishCount, type Menu } from '@/lib/menu-rules';
import { Tick } from './parts';

export function WrongMarks({ menu, onSaved }: { menu: Menu; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Ticked or not by the person. Otherwise: ticked when the name itself says it. */
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const list = menu.dishes.filter((d) => d.wrongMark);
  if (list.length === 0) return null;
  const isOn = (d: (typeof list)[number]) => ticks[d.id] ?? d.wrongMark === 'name';
  const ticked = list.filter(isOn);

  async function correct() {
    setBusy(true);
    try {
      const r = await api<{ count: number }>('/api/admin/menu/items/bulk', { json: { ids: ticked.map((d) => d.id), patch: { isVeg: false } } });
      toast(`Changed ${dishCount(r.count)}`);
      setOpen(false);
      await onSaved();
    } catch (e) { setOpen(false); toast(saidBy(e), 'danger'); } finally { setBusy(false); }
  }

  const title = list.length === 1 ? '1 dish may carry the wrong mark' : `${list.length} dishes may carry the wrong mark`;
  return (
    <>
      <Card tone="danger" onPress={() => setOpen(true)} label={title}>
        <Txt v="strong" color="danger">{title}</Txt>
        <Txt v="small" color="danger">Marked veg, but the name or the category says meat, fish or egg. Tap to check.</Txt>
      </Card>
      <Sheet open={open} onClose={() => setOpen(false)} title={title} busy={busy}>
        <Txt color="muted">They are marked veg, but the name or the category says meat, fish or egg. Egg counts as non-veg. Untick a dish that really is vegetarian.</Txt>
        {list.map((d) => <Tick key={d.id} raw title={d.name} sub={menu.categories.find((c) => c.id === d.categoryId)?.name} on={isOn(d)} onPress={() => setTicks((p) => ({ ...p, [d.id]: !isOn(d) }))} />)}
        <Button title={`Mark ${dishCount(ticked.length)} non-veg`} busy={busy} disabled={ticked.length === 0} onPress={() => void correct()} />
      </Sheet>
    </>
  );
}
