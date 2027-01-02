import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Badges, useRun } from '@/components/fleet/parts';
import { NumberCard } from '@/components/fleet/settings';
import { CallButton } from '@/components/riders/parts';
import { Badge, Button, Card, Empty, Row, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { CHECKED, STRANGE, VERDICT, words } from '@/lib/fleet';
import { dayClock } from '@/lib/format';
import { t } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Flagged {
  riderId: string; name: string | null; phone: string | null; isOnline: boolean; offersPaused: boolean; status: string; mockPingCount: number; spoofScore: number; verdict: string;
  flaggedAt: string | null; flaggedReason: string | null; lastSpoofAt: string | null; reviewedAt: string | null; recentKinds: string[];
}
interface Config { mockPingThreshold: number; autoPauseOffers: boolean; gateOnlineOnFailed: boolean }
const PATH = '/api/platform/rider-integrity';
type Act = 'clear' | 'keep' | 'pause' | 'resume';
const DONE: Record<Act, string> = { clear: 'Rider cleared', keep: 'Kept on the list', pause: 'New orders paused', resume: 'New orders on again' };

export default function Integrity() {
  const router = useRouter();
  const { me } = useSession();
  const { ask } = useFeedback();
  const { busy, run } = useRun();
  const load = useLoad<{ queue: Flagged[]; config: Config }>(PATH, { everyMs: 30_000, on: 'riders' });
  const canWrite = !!me?.can.includes('riders:write');
  const config = load.data?.config;

  const act = async (r: Flagged, action: Act) => {
    const name = r.name ?? r.phone ?? 'This rider';
    if (action === 'pause' && (await ask({ title: 'Stop new orders for this rider?', body: `${name} gets no new order offers until you allow them again. Orders on the way can be finished.`, yes: 'Stop new orders', danger: true })) === null) return;
    if (action === 'clear' && (await ask({ title: 'Clear this rider?', body: `${name}: you looked at it and found nothing wrong.`, yes: 'Clear' })) === null) return;
    await run(`${r.riderId}${action}`, async () => { await api(PATH, { json: { riderId: r.riderId, action } }); return DONE[action]; });
    void load.reload();
  };
  const save = async (patch: Partial<Config>) => {
    if (patch.autoPauseOffers && (await ask({ title: 'Stop new orders by itself?', body: 'A rider on this list then gets no new orders until somebody has looked at it.', yes: 'Turn on' })) === null) return;
    await run('config', async () => { await api(PATH, { method: 'PUT', json: patch }); return 'Saved'; });
    void load.reload();
  };

  return (
    <Screen back title="False positions" load={load}>
      <Txt color="muted">Riders whose phone seems to send a false position. Look at it before you decide: a phone can also be wrong.</Txt>
      {load.data?.queue.length === 0 && <Empty icon="shield-checkmark-outline" title="No riders on this list" />}
      {load.data?.queue.map((r) => (
        <Card key={r.riderId}>
          <Txt v="heading" translate="no">{r.name ?? r.phone ?? 'Rider'}</Txt>
          <Badges>
            <Badge text={CHECKED[r.status] ?? words(r.status)} tone={r.status === 'FLAGGED' ? 'danger' : 'neutral'} />
            {r.isOnline && <Badge text="On duty" tone="success" />}
            {r.offersPaused && <Badge text="New orders paused" tone="danger" icon="pause" />}
            <Badge text={`${r.mockPingCount} false positions`} tone={r.mockPingCount ? 'warning' : 'neutral'} icon="navigate" />
            <Badge text={`Score ${r.spoofScore}`} />
            <Badge text={VERDICT[r.verdict] ?? words(r.verdict)} tone={r.verdict === 'FAILED' ? 'danger' : 'neutral'} icon="phone-portrait" />
          </Badges>
          {r.flaggedReason ? <Txt translate="no">{r.flaggedReason}</Txt> : null}
          {r.flaggedAt ? <Txt v="small" color="muted">{`On the list since ${dayClock(r.flaggedAt)}`}</Txt> : null}
          {r.lastSpoofAt ? <Txt v="small" color="muted">{`Last time ${dayClock(r.lastSpoofAt)}`}</Txt> : null}
          {r.recentKinds.length > 0 && <Txt v="small" color="muted">{r.recentKinds.map((k) => t(STRANGE[k] ?? words(k))).join(', ')}</Txt>}
          {r.reviewedAt ? <Txt v="small" color="muted">{`Looked at ${dayClock(r.reviewedAt)}`}</Txt> : null}
          <CallButton phone={r.phone} />
          <Row icon="analytics" title="Work and phone history" onPress={() => router.push(`/p/fleet/insights/${r.riderId}` as never)} />
          {canWrite && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button kind="success" icon="checkmark" title="Clear" busy={busy === `${r.riderId}clear`} disabled={!!busy} onPress={() => void act(r, 'clear')} style={{ flexGrow: 1 }} />
              <Button kind="outline" title="Keep on the list" busy={busy === `${r.riderId}keep`} disabled={!!busy} onPress={() => void act(r, 'keep')} style={{ flexGrow: 1 }} />
              {r.offersPaused ? <Button kind="soft" icon="play" title="Allow new orders" busy={busy === `${r.riderId}resume`} disabled={!!busy} onPress={() => void act(r, 'resume')} style={{ flexGrow: 1 }} />
                : <Button kind="danger" icon="pause" title="Stop new orders" busy={busy === `${r.riderId}pause`} disabled={!!busy} onPress={() => void act(r, 'pause')} style={{ flexGrow: 1 }} />}
            </View>
          )}
        </Card>
      ))}
      {config && (
        <>
          <Txt v="heading" accessibilityRole="header">When a rider comes on this list</Txt>
          <NumberCard key={config.mockPingThreshold} disabled={!canWrite || !!busy} busy={busy === 'config'} onSave={(v) => void save(v)}
            fields={[{ key: 'mockPingThreshold', label: 'False positions in one shift', value: config.mockPingThreshold, min: 1, max: 100, whole: true }]} />
          <Card>
            <Toggle title="Stop new orders by itself" sub="No new orders for a rider on this list, until somebody has looked at it." value={config.autoPauseOffers} disabled={!canWrite || !!busy} onChange={(autoPauseOffers) => void save({ autoPauseOffers })} />
          </Card>
        </>
      )}
    </Screen>
  );
}
