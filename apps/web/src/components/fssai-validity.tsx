'use client';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { istTodayKey } from '@/lib/ist';

interface Dates { fssaiExpiresOn: string; fssaiCheckedOn: string }
interface Props extends Dates {
  onChange: (dates: Dates) => void;
  /** Names the date fields for a screen reader, e.g. "FSSAI valid until". */
  label: string;
  id?: string;
}

/** The end date of an FSSAI licence, or "No end date" with the day it was seen as active on FoSCoS. */
export function FssaiValidity({ fssaiExpiresOn, fssaiCheckedOn, onChange, label, id }: Props) {
  const [ticked, setTicked] = useState(!fssaiExpiresOn && !!fssaiCheckedOn);
  // A restored draft can bring a check date after the first render.
  const noEnd = ticked || (!fssaiExpiresOn && !!fssaiCheckedOn);
  return (
    <div className="space-y-1.5">
      {!noEnd && <Input id={id} aria-label={label} type="date" value={fssaiExpiresOn} onChange={(e) => onChange({ fssaiExpiresOn: e.target.value, fssaiCheckedOn: '' })} />}
      <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-0">
        <input type="checkbox" className="size-4" checked={noEnd} onChange={(e) => { setTicked(e.target.checked); onChange({ fssaiExpiresOn: '', fssaiCheckedOn: '' }); }} />
        No end date
      </label>
      {noEnd && (
        <label className="block text-xs">
          Checked on FoSCoS as active
          <Input type="date" max={istTodayKey()} value={fssaiCheckedOn} onChange={(e) => onChange({ fssaiExpiresOn: '', fssaiCheckedOn: e.target.value })} className="mt-1" />
          <span className="mt-1 block text-[11px] text-muted-foreground">Search the number on foscos.fssai.gov.in and enter the day you saw it as active.</span>
        </label>
      )}
    </div>
  );
}
