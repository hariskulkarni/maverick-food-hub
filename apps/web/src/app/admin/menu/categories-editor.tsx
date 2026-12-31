'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDown, ArrowUp, CalendarClock, Clock, GripVertical, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ImageUploader } from '@/components/image-uploader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { reportApiError } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import { many, Pick, send } from './bulk-dialogs';
import { CategorySchedulePanel } from './category-schedule-panel';

interface Actions { onEditItems: (id: string) => void; onAddItems: (id: string) => void; onImport?: (id: string) => void }

export function CategoriesEditor({ branchId, categories, counts, ...actions }: { branchId: string; categories: any[]; counts: Record<string, number> } & Actions) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [order, setOrder] = useState(categories);
  const [saving, setSaving] = useState(false);
  const [said, setSaid] = useState('');
  useEffect(() => setOrder(categories), [categories]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  async function moveTo(from: number, to: number) {
    if (saving || from === to || to < 0 || to >= order.length) return;
    const next = arrayMove(order, from, to);
    setOrder(next);
    setSaid(`${order[from].name} is now number ${to + 1} of ${order.length}`);
    setSaving(true);
    try {
      const r = await send('/api/admin/storefront/categories', { items: next.map((c, i) => ({ id: c.id, sortOrder: i })) }, 'PATCH');
      if (!r?.ok) { setOrder(order); setSaid('The order was not saved'); if (r) await reportApiError(r, 'The order was not saved'); return; }
      router.refresh();
    } finally { setSaving(false); }
  }
  const onDragEnd = ({ active, over }: DragEndEvent) => { if (over) moveTo(order.findIndex((c) => c.id === active.id), order.findIndex((c) => c.id === over.id)); };

  return (
    <div className="space-y-3">
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
          const r = await send('/api/admin/menu/categories', { branchId, name: name.trim(), slug, sortOrder: Math.max(0, ...categories.map((c) => c.sortOrder)) + 1 });
          if (!r) return;
          if (!r.ok) { await reportApiError(r, 'Could not add the category'); return; }
          setName(''); router.refresh(); toast.success('Category added');
        }}
      >
        <Input aria-label="New category name" value={name} onChange={(e) => setName(e.target.value)} placeholder="New category name" />
        <Button>Add</Button>
      </form>
      <p className="text-sm text-muted-foreground">Customers see categories in this order. Drag them, or use the arrows.</p>
      <p role="status" className="sr-only">{said}</p>
      {/* A fixed id: dnd-kit numbers its own differently on the server and in the browser. */}
      <DndContext id="menu-categories" sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={order.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          <ul className="grid grid-cols-1 gap-2">
            {order.map((c, i) => (
              <CategoryRow key={c.id} branchId={branchId} category={c} others={categories.filter((o) => o.id !== c.id)} dishes={counts[c.id] ?? 0} saving={saving}
                onUp={i > 0 ? () => moveTo(i, i - 1) : undefined} onDown={i < order.length - 1 ? () => moveTo(i, i + 1) : undefined} {...actions} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </div>
  );
}

function CategoryRow({ branchId, category, others, dishes, saving, onUp, onDown, onEditItems, onAddItems, onImport }: {
  branchId: string; category: any; others: any[]; dishes: number; saving: boolean; onUp?: () => void; onDown?: () => void;
} & Actions) {
  const router = useRouter();
  const [active, setActive] = useState(!!category.isActive);
  useEffect(() => setActive(!!category.isActive), [category.isActive]); // changed elsewhere, such as by an undo
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [dialog, setDialog] = useState<'edit' | 'merge' | 'delete' | null>(null);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: category.id });

  // Server-derived status snapshot (provided by /admin/menu page). Resolves
  // the category to one of: Available now / Off-hours / Disabled / No schedule.
  const status = category.statusNow ?? { available: active, reason: active ? 'available' : 'disabled' };
  const scheduleEnabled = !!category.scheduleEnabled;

  async function toggle(next: boolean, cascadeItems = false) {
    setBusy(true);
    try {
      const r = await send(`/api/admin/menu/categories/${category.id}/toggle`, { isActive: next, cascadeItems });
      if (!r) return;
      if (!r.ok) { await reportApiError(r, 'Could not toggle category'); return; }
      const { itemCount } = await r.json();
      setActive(next);
      toast.success(cascadeItems ? `${next ? 'Enabled' : 'Disabled'} category + ${itemCount} items` : `${next ? 'Enabled' : 'Disabled'} ${category.name}`);
      router.refresh();
    } finally { setBusy(false); }
  }

  async function duplicate() {
    setBusy(true);
    try {
      const r = await send('/api/admin/menu/duplicate', { branchId, categoryId: category.id });
      if (!r) return;
      if (!r.ok) { await reportApiError(r, 'Could not duplicate it'); return; }
      toast.success(`Added ${(await r.json()).name}`, { description: 'It is switched off until you turn it on.' });
      router.refresh();
    } finally { setBusy(false); }
  }

  async function remove() {
    if (dishes > 0) { setDialog('delete'); return; }
    if (!confirm(`Delete the category ${category.name}? It has no dishes.`)) return;
    const r = await fetch(`/api/admin/menu/categories/${category.id}`, { method: 'DELETE' }).catch(() => null);
    if (!r) { toast.error('Not deleted', { description: 'Network problem. Check your connection and try again.' }); return; }
    if (!r.ok) { await reportApiError(r, 'Not deleted'); return; }
    toast.success('Deleted');
    router.refresh();
  }

  const action = (label: string, run: () => void) => (
    <button type="button" className="block w-full rounded-md px-3 py-2.5 text-left text-sm hover:bg-accent" onClick={() => { setMenuOpen(false); run(); }}>{label}</button>
  );

  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={cn('rounded-lg border bg-card', menuOpen && 'relative z-20', isDragging && 'relative z-10 opacity-70')}>
      <div className="flex flex-wrap items-center gap-2 p-3">
        <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Move ${category.name}`} className="touch-none rounded-md p-2 text-muted-foreground hover:bg-accent"><GripVertical className="size-4" /></button>
        <div className="flex min-w-[140px] flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="min-w-0 break-words font-medium" translate="no">{category.name}</span>
          <span className="text-xs text-muted-foreground">{many(dishes)}</span>
          <StatusBadge status={status} scheduleEnabled={scheduleEnabled} />
        </div>
        <div className="flex">
          <Button type="button" size="icon" variant="ghost" disabled={!onUp || saving} onClick={onUp} aria-label={`Move ${category.name} up`}><ArrowUp className="size-4" /></Button>
          <Button type="button" size="icon" variant="ghost" disabled={!onDown || saving} onClick={onDown} aria-label={`Move ${category.name} down`}><ArrowDown className="size-4" /></Button>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end sm:gap-x-2">
          <Button size="sm" variant={scheduleEnabled ? 'default' : 'outline'} onClick={() => setScheduleOpen((o) => !o)} className="gap-1.5">
            <CalendarClock className="size-3.5" />
            {scheduleEnabled ? 'Schedule' : 'Set schedule'}
          </Button>
          <Switch checked={active} disabled={busy} onCheckedChange={(v) => toggle(!!v, false)} aria-label={`${category.name} switched on`} />
          <Button size="icon" variant="ghost" onClick={() => setDialog('edit')} aria-label={`Edit ${category.name}`}><Pencil className="size-4" /></Button>
          <div className="relative">
            <Button size="icon" variant="ghost" disabled={busy} onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen} aria-label={`More actions for ${category.name}`}><MoreHorizontal className="size-4" /></Button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                <div className="absolute right-0 z-20 mt-1 w-64 rounded-lg border bg-popover p-1 shadow-md" onKeyDown={(e) => e.key === 'Escape' && setMenuOpen(false)}>
                  {action('Add many items here', () => onAddItems(category.id))}
                  {onImport && action('Import items here', () => onImport(category.id))}
                  {action('Select and edit all items', () => onEditItems(category.id))}
                  {action('Duplicate category', duplicate)}
                  {others.length > 0 && action('Merge into another category', () => setDialog('merge'))}
                  {action('Disable category + all items', () => toggle(false, true))}
                  {action('Enable category + all items', () => toggle(true, true))}
                </div>
              </>
            )}
          </div>
          <Button size="icon" variant="ghost" onClick={remove} aria-label={`Delete ${category.name}`}><Trash2 className="size-4" /></Button>
        </div>
      </div>
      {scheduleOpen && (
        <div className="border-t bg-muted/30 p-3">
          <CategorySchedulePanel
            categoryId={category.id}
            initial={{
              scheduleEnabled,
              rows: (category.availabilities ?? []).map((r: any) => ({
                dayOfWeek: r.dayOfWeek, startMin: r.startMin, endMin: r.endMin
              }))
            }}
            onClose={() => setScheduleOpen(false)}
          />
        </div>
      )}
      {dialog === 'edit' && <EditCategoryDialog category={category} onClose={() => setDialog(null)} />}
      {(dialog === 'merge' || dialog === 'delete') && <MergeDialog branchId={branchId} category={category} others={others} dishes={dishes} deleting={dialog === 'delete'} onClose={() => setDialog(null)} />}
    </li>
  );
}

function EditCategoryDialog({ category, onClose }: { category: any; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState<string>(category.name);
  const [imageUrl, setImageUrl] = useState<string>(category.imageUrl ?? '');
  const [busy, setBusy] = useState(false);
  const patch = { ...(name.trim() !== category.name ? { name: name.trim() } : {}), ...(imageUrl !== (category.imageUrl ?? '') ? { imageUrl } : {}) };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await send(`/api/admin/menu/categories/${category.id}`, patch, 'PATCH');
      if (!r) return;
      if (!r.ok) { await reportApiError(r, 'Not saved'); return; }
      toast.success('Saved');
      onClose();
      router.refresh();
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Edit category</DialogTitle></DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div>
            <Label htmlFor="category-name">Name</Label>
            <Input id="category-name" className="mt-1" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <ImageUploader value={imageUrl} onChange={(url) => setImageUrl(url ?? '')} folder="categories" label="Photo" />
          <Button type="submit" className="w-full" disabled={busy || !name.trim() || Object.keys(patch).length === 0}>{busy ? 'Saving…' : 'Save'}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Merge, and delete with a new place for the dishes, are the same change. */
function MergeDialog({ branchId, category, others, dishes, deleting, onClose }: { branchId: string; category: any; others: any[]; dishes: number; deleting: boolean; onClose: () => void }) {
  const router = useRouter();
  const [intoId, setIntoId] = useState<string>('');
  const [sameName, setSameName] = useState('keep');
  const [same, setSame] = useState<{ name: string; newName: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const url = `/api/admin/menu/categories/${category.id}/merge`;

  useEffect(() => {
    if (!intoId) return;
    let stale = false;
    setSame(null);
    (async () => {
      const r = await send(url, { branchId, intoId, preview: true });
      if (stale || !r) return;
      if (!r.ok) { await reportApiError(r, 'This cannot be done'); return; }
      setSame((await r.json()).same);
    })();
    return () => { stale = true; };
  }, [intoId, branchId, url]);

  async function save() {
    setBusy(true);
    try {
      const r = await send(url, { branchId, intoId, sameName });
      if (!r) return;
      if (!r.ok) { await reportApiError(r, 'Nothing was changed'); return; }
      toast.success(`Moved ${many((await r.json()).count)}`, { description: 'You can undo this in History.' });
      onClose();
      router.refresh();
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{deleting ? `Delete ${category.name}` : `Merge ${category.name} into another category`}</DialogTitle></DialogHeader>
        {others.length === 0 ? (
          <p className="text-sm">This category has {many(dishes)} and is your only category. Add another category first, so its items have a place to go.</p>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">Its {many(dishes)} move to the end of the category you choose. Then {category.name} is removed. No item is deleted.</p>
            <Pick id="merge-into" label={deleting ? 'Where should its items go?' : 'Merge into'} value={intoId} onChange={setIntoId} options={others.map((c): [string, string] => [c.id, c.name])} />
            {same && same.length > 0 && (
              <>
                <div role="status" className="rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm">
                  {same.length === 1 ? 'One name is' : `${same.length} names are`} in both categories. The moved one gets a new name:
                  <ul className="mt-1 list-disc pl-5">{same.slice(0, 10).map((s) => <li key={s.newName}>{s.newName}</li>)}</ul>
                  {same.length > 10 && <p>and {same.length - 10} more</p>}
                </div>
                <Pick id="merge-same" label="Items with the same name" value={sameName} onChange={setSameName} options={[['keep', 'Keep both on the menu'], ['off', 'Hide the moved one from customers']]} />
              </>
            )}
            <Button type="button" className="w-full" disabled={busy || !same} onClick={save}>{busy ? 'Saving…' : deleting ? 'Move the items and delete' : 'Merge'}</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Compact status pill: Available now / Off-hours / Disabled / No-rows.
 *
 * Kitchen + admin still see the row regardless — this is the "see at a glance
 * which menu sections are live right now" indicator.
 */
function StatusBadge({ status, scheduleEnabled }: { status: { available: boolean; reason: string }; scheduleEnabled: boolean }) {
  if (!scheduleEnabled && status.available) {
    return <Badge variant="muted" className="text-[10px]">Always on</Badge>;
  }
  if (status.reason === 'disabled') {
    return <Badge variant="destructive" className="text-[10px]">Disabled</Badge>;
  }
  if (status.available) {
    return <Badge variant="success" className="text-[10px] gap-1"><Clock className="size-2.5" /> Available now</Badge>;
  }
  if (status.reason === 'no_schedule_rows') {
    return <Badge variant="warning" className="text-[10px]">No schedule</Badge>;
  }
  return <Badge variant="warning" className="text-[10px] gap-1"><Clock className="size-2.5" /> Off-hours</Badge>;
}
