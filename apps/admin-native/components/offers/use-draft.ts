import { useState } from 'react';
import { useUnsaved } from '@/components/menu/parts';
import { useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { saidBy } from '@/lib/menu';
import { refusalReason, refusedFields } from '@/lib/menu-rules';
import { changes, type Wrong } from '@/lib/offers';

/** The form of one promotion: what was touched, what is wrong with it, and saving it. */
export function useDraft<T extends object>(start: T, check: (d: T, now: number) => Wrong) {
  const { toast } = useFeedback();
  const [edits, setEdits] = useState<Partial<T>>({});
  const [refused, setRefused] = useState<Wrong>({});
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [now] = useState(() => Date.now());
  const data = { ...start, ...edits };
  const wrong = check(data, now);
  const dirty = Object.keys(changes(data, start)).length > 0;
  const leave = useUnsaved(dirty || sending);
  const set = (patch: Partial<T>) => { setEdits((e) => ({ ...e, ...patch })); setRefused({}); };
  /** Sends the form once; `after` runs when the server took it. */
  async function save(path: string, method: 'POST' | 'PATCH', json: object, after: () => Promise<void>) {
    setTried(true);
    const first = Object.values(wrong)[0];
    // The field may be far up the screen, so the reason is said here too.
    if (first) { haptic.refused(); toast(first, 'danger'); return; }
    setBusy(true);
    try { await api(path, { method, json }); toast('Saved'); await after(); } catch (e) {
      if (e instanceof ApiError) setRefused(refusalReason(e.body) === 'duplicate_code' ? { code: e.message } : refusedFields(e.body));
      toast(saidBy(e), 'danger');
    } finally { setBusy(false); }
  }
  return { data, set, /** What is missing now, also before the first try to save. */ wrong, errors: { ...refused, ...(tried ? wrong : {}) } as Wrong, dirty, busy, setBusy, sending, setSending, leave, save };
}
