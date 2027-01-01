'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { toast } from 'sonner';
import { reportApiError } from '@/lib/api-error';
import { Plus, Pencil, Power, Armchair } from 'lucide-react';
import { HelpButton } from '@/components/help/help-button';

interface Branch { id: string; name: string }
interface TableRow {
  id: string;
  branchId: string;
  name: string;
  capacity: number;
  sortOrder: number;
  isActive: boolean;
}

export function TablesClient({
  dineInEnabled, branches, initialTables
}: { dineInEnabled: boolean; branches: Branch[]; initialTables: TableRow[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<TableRow | null>(null);
  const [open, setOpen] = useState(false);

  function openNew() { setEditing(null); setOpen(true); }
  function openEdit(t: TableRow) { setEditing(t); setOpen(true); }

  async function toggleActive(t: TableRow) {
    const r = await fetch(`/api/admin/tables/${t.id}`, {
      method: t.isActive ? 'DELETE' : 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: t.isActive ? undefined : JSON.stringify({ isActive: true })
    });
    if (!r.ok) { await reportApiError(r, 'Update failed'); return; }
    toast.success(t.isActive ? 'Table deactivated' : 'Table reactivated');
    router.refresh();
  }

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-4xl">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary">
            <Armchair className="size-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="display text-2xl font-semibold">Tables</h1>
              <HelpButton appArea="admin.reservations" />
            </div>
            <p className="text-sm text-muted-foreground">Manage the tables guests can reserve for dine-in.</p>
          </div>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button onClick={openNew}><Plus className="size-4" /> Add table</Button>
          </DialogTrigger>
          {/* Mounted per opening: the form copies its row into state once. */}
          {open && <TableDialog editing={editing} branches={branches} onDone={() => { setOpen(false); router.refresh(); }} />}
        </Dialog>
      </header>

      {!dineInEnabled && (
        <div className="rounded-lg border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">
          Dine-in reservations are currently turned off. You can still set up tables here; enable dine-in in{' '}
          <span className="font-medium">Settings → Order flow</span> to start taking reservations.
        </div>
      )}

      {initialTables.length === 0 ? (
        <Card><CardContent className="p-0">
          <EmptyState
            icon={Armchair}
            title="No tables yet"
            description="Add your first table to start accepting dine-in reservations."
          />
        </CardContent></Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {initialTables.map((t) => (
            <Card key={t.id} className={t.isActive ? '' : 'opacity-60'}>
              <CardContent className="flex items-center justify-between gap-3 p-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium" translate="no">{t.name}</span>
                    {branches.length > 1 && <Badge variant="muted" translate="no">{branches.find((b) => b.id === t.branchId)?.name}</Badge>}
                    {!t.isActive && <Badge variant="muted">Inactive</Badge>}
                  </div>
                  <div className="text-xs text-muted-foreground">Seats {t.capacity} · order {t.sortOrder}</div>
                </div>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" onClick={() => openEdit(t)} aria-label={`Edit ${t.name}`}>
                    <Pencil className="size-4" />
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => toggleActive(t)} title={t.isActive ? 'Deactivate' : 'Reactivate'} aria-label={t.isActive ? `Deactivate ${t.name}` : `Reactivate ${t.name}`}>
                    <Power className={`size-4 ${t.isActive ? 'text-destructive' : 'text-success'}`} />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function TableDialog({ editing, branches, onDone }: { editing: TableRow | null; branches: Branch[]; onDone: () => void }) {
  const [name, setName] = useState(editing?.name ?? '');
  const [capacity, setCapacity] = useState(editing?.capacity ?? 2);
  const [sortOrder, setSortOrder] = useState(editing?.sortOrder ?? 0);
  const [isActive, setIsActive] = useState(editing?.isActive ?? true);
  const [branchId, setBranchId] = useState(editing?.branchId ?? branches[0]!.id);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100) { toast.error('Seats must be a whole number from 1 to 100.'); return; }
    setBusy(true);
    try {
      const body = JSON.stringify({ name, capacity, sortOrder, isActive });
      const r = editing
        ? await fetch(`/api/admin/tables/${editing.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body })
        : await fetch('/api/admin/tables', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ branchId, name, capacity, sortOrder, isActive }) });
      if (!r.ok) { await reportApiError(r, 'Save failed'); return; }
      toast.success(editing ? 'Table updated' : 'Table added');
      onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{editing ? 'Edit table' : 'Add table'}</DialogTitle>
      </DialogHeader>
      <div className="space-y-4">
        {/* A table stays in its branch: its bookings belong there. */}
        {!editing && branches.length > 1 && (
          <div className="space-y-1.5">
            <Label htmlFor="table-branch" className="text-xs font-medium text-muted-foreground">Branch</Label>
            <select id="table-branch" value={branchId} onChange={(e) => setBranchId(e.target.value)} className="h-10 w-full rounded-md border bg-card px-2 text-sm">
              {branches.map((b) => <option key={b.id} value={b.id} translate="no">{b.name}</option>)}
            </select>
          </div>
        )}
        <div className="space-y-1.5">
          <Label className="text-xs font-medium text-muted-foreground">Name</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="T1, Window 4, Patio A" />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">Capacity (seats)</Label>
            <Input type="number" min={1} max={100} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">Sort order</Label>
            <Input type="number" min={0} value={sortOrder} onChange={(e) => setSortOrder(Number(e.target.value))} />
          </div>
        </div>
        <div className="flex items-center justify-between">
          <Label className="text-sm">Active</Label>
          <Switch checked={isActive} onCheckedChange={setIsActive} />
        </div>
      </div>
      <DialogFooter>
        <Button onClick={save} disabled={busy || !name.trim()}>
          {busy ? 'Saving…' : editing ? 'Save table' : 'Add table'}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
