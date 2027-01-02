import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useKept } from '@/components/platform/hooks';
import { Head, useSteps, Wrap } from '@/components/people/parts';
import { at, send, SYNC, type Overview } from '@/components/system/novaryq';
import { Badge, Button, Card, Chips, Screen, Txt } from '@/components/ui';
import { dayClock } from '@/lib/format';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Sync { id: string; orderId: string; state: string; attempts: number; lastError: string | null; lastStatus: string | null; novaryqOrderNumber: string | null; updatedAt: string; order: { code: string } | null }
interface Message { id: string; event: string; receivedAt: string; processedAt: string | null; error: string | null; attempts: number }

export default function NovaryqLog() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [state, setState] = useState('');
  const over = useLoad<Overview>(at(id));
  const load = useKept(useLoad<{ syncs: Sync[]; events: Message[] }>(at(id, `/syncs${state && `?state=${state}`}`), { everyMs: 30_000 }));
  const { busy, run, toast } = useSteps(load.reload);
  const d = load.data;
  const again = (s: Sync) => void run(s.id, async () => { await send(id, `/syncs/${encodeURIComponent(s.id)}/replay`, 'POST'); toast('It is sent again soon'); });
  return (
    <Screen title="Orders and messages" sub="Novaryq POS" back load={load} top={<Chips<string> value={state} onChange={setState} items={[{ id: '', label: 'All' }, ...Object.entries(SYNC).map(([key, s]) => ({ id: key, label: s.label }))]} />}>
      {d?.syncs.length === 0 && <Card><Txt color="muted">Nothing here yet.</Txt></Card>}
      {d?.syncs.map((s) => (
        <Card key={s.id}>
          <Txt v="strong" translate="no">{s.order?.code ?? s.orderId}</Txt>
          <Wrap><Badge text={SYNC[s.state]?.label ?? s.state} tone={SYNC[s.state]?.tone} icon="paper-plane" />{s.novaryqOrderNumber && <Badge text={`In the POS: ${s.novaryqOrderNumber}`} />}</Wrap>
          <Txt v="small" color="muted">{`${s.attempts} tries, ${dayClock(s.updatedAt)}`}</Txt>
          {s.lastStatus ? <Txt v="small" color="muted" translate="no">{s.lastStatus}</Txt> : null}
          {s.lastError ? <Txt v="small" color="danger" translate="no">{s.lastError}</Txt> : null}
          {(s.state === 'FAILED' || s.state === 'DEAD') && <Button kind="soft" icon="refresh" title="Send it again" busy={busy === s.id} disabled={!!busy || !over.data?.flagEnabled} onPress={() => again(s)} />}
        </Card>
      ))}
      {d && (
        <Card>
          <Head>Messages received from Novaryq</Head>
          {d.events.length === 0 && <Txt color="muted">None yet.</Txt>}
          {d.events.map((e) => (
            <View key={e.id} style={{ gap: 2, paddingVertical: space.sm }}>
              <Txt translate="no">{e.event}</Txt>
              <Txt v="small" color="muted">{dayClock(e.receivedAt)}</Txt>
              <Txt v="small" color={e.error ? 'danger' : 'muted'}>{e.processedAt ? (e.error ? 'Not handled' : 'Handled') : `Waiting, ${e.attempts} tries`}</Txt>
              {e.error ? <Txt v="small" color="muted" translate="no">{e.error}</Txt> : null}
            </View>
          ))}
        </Card>
      )}
    </Screen>
  );
}
