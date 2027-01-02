/** What every settings form shares: what was changed, saving it, and where the refusal of the server is shown. */
import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useUnsaved } from '@/components/menu/parts';
import { useFeedback } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { saidBy } from '@/lib/menu';
import { refusedFields } from '@/lib/menu-rules';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Edits beside what is saved, so an answer that arrives later never overwrites what was typed. */
export function useEdit<T extends object>(start: T | undefined) {
  const [edit, setEdit] = useState<Partial<T>>({});
  const changed = (start ? Object.fromEntries(Object.entries(edit).filter(([k, v]) => !same(v, start[k as keyof T]))) : {}) as Partial<T>;
  return { v: start && { ...start, ...edit }, changed, dirty: Object.keys(changed).length > 0, set: (patch: Partial<T>) => setEdit((e) => ({ ...e, ...patch })), reset: () => setEdit({}) };
}

/** Runs a save, says how it went, and goes back. `errors`: the refused fields. */
export function useSave(dirty: boolean) {
  const router = useRouter();
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const leave = useUnsaved(dirty);
  const save = async (work: () => Promise<unknown>, said: string, then: (() => void) | 'stay' = () => router.back()) => {
    setBusy(true);
    setErrors({});
    try {
      await work();
      toast(said);
      if (then !== 'stay') leave(then);
      return true;
    } catch (e) {
      if (e instanceof ApiError) setErrors(refusedFields(e.body));
      toast(saidBy(e), 'danger');
      return false;
    } finally { setBusy(false); }
  };
  return { busy, errors, save, leave };
}
