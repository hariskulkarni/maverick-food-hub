/** Small parts shared by the rider pages. */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { TimeField } from '@/components/menu/parts';
import { saidBy } from '@/components/riders/parts';
import { Field, useFeedback } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { whenIso, type When } from '@/lib/fleet';
import { space } from '@/lib/theme';

export const NUMBERS = { keyboardType: 'decimal-pad', autoComplete: 'off' } as const;
export const Tiles = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>{children}</View>;
export const Badges = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{children}</View>;

/** Runs one change at a time. The job returns what to say when it worked; a refusal shows the server's words. */
export function useRun() {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, job: () => Promise<string>): Promise<boolean> => {
    setBusy(key);
    try { toast(await job()); return true; } catch (e) {
      toast(e instanceof ApiError && e.status > 0 && e.status < 500 ? saidBy(e) : 'We could not confirm this. It may have worked. Look at what is shown now before you try again.', 'danger');
      return false;
    } finally { setBusy(null); }
  };
  return { busy, run };
}

/** A day and a time, both India time. */
export function WhenField({ label, hint, value, onChange }: { label: string; hint: string; value: When; onChange: (w: When) => void }) {
  return (
    <View style={{ gap: space.sm }}>
      <Field label={label} hint={hint} value={value.d} onChangeText={(d) => onChange({ ...value, d })} error={whenIso(value) === undefined ? 'Enter the date as day, month, year. Example: 31/01/2027' : null}
        keyboardType="numbers-and-punctuation" maxLength={10} autoComplete="off" placeholder="dd/mm/yyyy" />
      {value.d.trim() ? <TimeField label="Time" value={value.m} onChange={(m) => onChange({ ...value, m })} /> : null}
    </View>
  );
}

/** A table from the server as a file. The copy in the app's cache is deleted afterwards: it names people. */
export { useExport as useTableFile } from '@/components/reports/export';
