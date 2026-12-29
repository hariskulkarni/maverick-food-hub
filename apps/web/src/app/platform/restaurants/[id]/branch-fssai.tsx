'use client';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { reportApiError } from '@/lib/api-error';
import { safeMediaUrl } from '@/lib/safe-media-url';
import { fssaiBlocker } from '@/server/food-license';

interface Props {
  restaurantId: string;
  branch: { id: string; name: string; fssaiLicenseNumber: string | null; fssaiExpiresOn: string | null; fssaiLicenseImageUrl: string | null };
  onSaved: () => void;
}

/** FSSAI number, expiry and scan of one branch, with an edit form for the platform team. */
export function BranchFssai({ restaurantId, branch, onSaved }: Props) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [number, setNumber] = useState(branch.fssaiLicenseNumber ?? '');
  const [expiresOn, setExpiresOn] = useState(branch.fssaiExpiresOn?.slice(0, 10) ?? '');
  const scan = safeMediaUrl(branch.fssaiLicenseImageUrl);
  const issue = fssaiBlocker(branch.fssaiLicenseNumber, branch.fssaiExpiresOn);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await fetch(`/api/platform/restaurants/${restaurantId}/fssai`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ branchId: branch.id, number, expiresOn }),
    }).catch(() => null);
    setBusy(false);
    if (!r) return toast.error('Network problem. Not saved.');
    if (!r.ok) return reportApiError(r, 'FSSAI not saved');
    toast.success('FSSAI details saved');
    setEditing(false);
    onSaved();
  }

  if (editing) {
    return (
      <form onSubmit={save} className="mt-2 flex flex-wrap items-center gap-2">
        <Input aria-label={`FSSAI number for ${branch.name}`} inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="14 digits" className="h-9 w-44" />
        <Input aria-label={`FSSAI expiry for ${branch.name}`} type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} className="h-9 w-40" />
        <Button size="sm" type="submit" disabled={busy}>Save</Button>
        <Button size="sm" type="button" variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
      </form>
    );
  }
  return (
    <div className="mt-1 text-[11px]">
      {branch.fssaiLicenseNumber && <span className="text-muted-foreground">FSSAI {branch.fssaiLicenseNumber}{branch.fssaiExpiresOn ? `, valid until ${branch.fssaiExpiresOn.slice(0, 10)}` : ''} </span>}
      {issue && <span className="font-medium text-destructive">{issue} </span>}
      {scan && <a href={scan} target="_blank" rel="noreferrer" className="text-primary underline">View scan</a>}{' '}
      <button type="button" className="text-primary underline" onClick={() => setEditing(true)}>{branch.fssaiLicenseNumber ? 'Edit' : 'Add FSSAI'}</button>
    </div>
  );
}
