/** Whether a branch takes orders, with pausing and resuming. */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Badge, Button, Card, Chips, Sheet, Txt, useFeedback, type IconName } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { PAUSE_REASONS, PAUSE_TIMES, pausedText, type BranchNow } from '@/lib/orders';
import { space, type Tone } from '@/lib/theme';
import { changed } from '@/lib/use-load';
import { useNow } from './index';

const LOOK: Record<BranchNow['state'], { tone: Tone; icon: IconName; text: string }> = {
  open: { tone: 'success', icon: 'checkmark-circle', text: 'Open' },
  paused: { tone: 'danger', icon: 'pause-circle', text: 'Paused' },
  closed: { tone: 'warning', icon: 'time', text: 'Closed' },
  off: { tone: 'danger', icon: 'power', text: 'Switched off' },
};

function MinutesLeft({ until, onOver }: { until: string; onOver: () => void }) {
  const left = Math.ceil((new Date(until).getTime() - useNow(1000)) / 60_000);
  const over = left <= 0;
  const done = useRef(onOver);
  useEffect(() => { done.current = onOver; }, [onOver]);
  useEffect(() => { if (over) done.current(); }, [over]);
  return <Txt v="heading" num>{`${Math.max(0, left)} min left`}</Txt>;
}

export function BranchCard({ branch: b, onChanged }: { branch: BranchNow; onChanged: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState(PAUSE_REASONS[0]!);
  const [minutes, setMinutes] = useState<(typeof PAUSE_TIMES)[number]['minutes']>(15);
  const look = LOOK[b.state];

  async function send(path: 'pause' | 'unpause', json?: unknown) {
    setBusy(true);
    try {
      await api(`/api/admin/branch/${b.id}/${path}`, { method: 'POST', json });
      toast(path === 'unpause' ? 'Pause ended' : minutes === null ? 'Branch paused until you resume' : `Branch paused for ${minutes} min`);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Flavrly could not do this. Try again.', 'danger');
    } finally {
      setOpen(false); // also after a refusal: the message is not seen behind an open sheet
      changed('orders');
      await onChanged();
      setBusy(false);
    }
  }

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Txt v="heading" translate="no" style={{ flex: 1 }}>{b.name}</Txt>
        <Badge text={look.text} tone={look.tone} icon={look.icon} />
      </View>
      <Txt color="muted">{b.label}</Txt>
      {b.paused ? (
        <>
          {b.until ? <MinutesLeft until={b.until} onOver={() => void onChanged()} /> : null}
          {b.reason ? <Txt v="small" color="muted">{b.reason}</Txt> : null}
          {b.customerSees ? <><Txt v="small" color="muted">Customers see:</Txt><Txt>{b.customerSees}</Txt></> : null}
          <Button kind="success" icon="play" title="Resume orders" busy={busy} onPress={() => void send('unpause')} />
        </>
      ) : b.state !== 'off' && (
        <Button kind="outline" icon="pause" title="Pause orders" onPress={() => setOpen(true)} />
      )}
      <Sheet open={open} onClose={() => setOpen(false)} title="Pause orders" busy={busy}>
        <Txt v="strong" translate="no">{b.name}</Txt>
        <Txt v="small" color="muted">How long</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {PAUSE_TIMES.map((t) => <Button key={t.label} kind={t.minutes === minutes ? 'primary' : 'outline'} title={t.label} style={{ flexGrow: 1, flexBasis: '45%' }} onPress={() => setMinutes(t.minutes)} />)}
        </View>
        <Txt v="small" color="muted">Reason</Txt>
        <View style={{ marginHorizontal: -space.lg }}><Chips items={PAUSE_REASONS.map((r) => ({ id: r, label: r }))} value={reason} onChange={setReason} /></View>
        <Txt v="small" color="muted">Customers will see:</Txt>
        <Txt>{pausedText(minutes)}</Txt>
        <Txt v="small" color="muted">Orders you already have go on as usual.</Txt>
        <Button kind="danger" icon="pause" title={minutes === null ? 'Pause until I resume' : `Pause for ${minutes} min`} busy={busy} onPress={() => void send('pause', { minutes, reason })} />
        <Button kind="plain" title="Cancel" disabled={busy} onPress={() => setOpen(false)} />
      </Sheet>
    </Card>
  );
}
