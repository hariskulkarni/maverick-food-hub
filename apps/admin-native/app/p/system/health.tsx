import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Progress } from '@/components/menu/photo-field';
import { Head, useSteps, Wrap } from '@/components/people/parts';
import { Fact } from '@/components/riders/parts';
import { bytes, lasted } from '@/components/system/rules';
import { Badge, Button, Card, Screen, StatTile, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { ago } from '@/lib/format';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Health {
  db: { ok: boolean; latencyMs?: number; error?: string }; errorCount: number;
  recentErrors: { id: string; level: string; source: string; message: string; lastSeenAt: string }[];
  integrations: { provider: string; count: number; connected: number; failed: number; lastTestedAt: string | null; lastError: string | null }[];
  lastBackup: { status: 'ok' | 'stale' | 'failed' | 'never'; ageHours: number | null };
  summary: { deploymentMode: string; storageProvider: string; loginCodes: string; smsProvider: string; whatsappProvider: string; emailProvider: string };
  uptime: number; nodeVersion: string; rss: number;
}
interface Cleanup { targets: { key: string; label: string; bytes: number; cleared: boolean; note?: string }[]; totalBytes: number; diskBefore: Disk | null; diskAfter: Disk | null }
interface Disk { totalBytes: number; usedBytes: number; freeBytes: number; usedPct: number }
const BACKUP = { ok: 'The last nightly backup worked', stale: 'Late: no good backup in more than a day', failed: 'The last backup failed', never: 'No backup has worked yet' };

export default function HealthPage() {
  const router = useRouter();
  const load = useLoad<Health>('/api/app/admin/system/health', { everyMs: 60_000 });
  const disk = useLoad<Cleanup>('/api/platform/system/cleanup');
  const { busy, guard, toast } = useSteps(disk.reload);
  const d = load.data;
  const [ran, setRan] = useState<Cleanup | null>(null);
  const report = ran ?? disk.data;
  const use = report?.diskAfter ?? report?.diskBefore;
  const clean = () => guard('clean', { title: 'Clean up the server now?', body: 'This clears build caches and app logs. Pictures, the database and the settings are never touched.', yes: 'Clean up' }, async () => {
    const r = await api<Cleanup>('/api/platform/system/cleanup', { method: 'POST', timeoutMs: 120_000 });
    setRan(r);
    toast(`${bytes(r.totalBytes)} freed`);
  });
  return (
    <Screen title="System health" sub={d?.summary.deploymentMode} back load={load}>
      {d && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
            <StatTile label="Database" value={d.db.ok ? `${d.db.latencyMs} ms` : 'Not reachable'} sub={d.db.ok ? 'It answers' : d.db.error} icon={d.db.ok ? 'checkmark-circle' : 'close-circle'} tone={d.db.ok ? 'success' : 'danger'} />
            <StatTile label="Website running" value={lasted(d.uptime)} sub={`Node ${d.nodeVersion}, ${bytes(d.rss)} memory`} icon="server" tone="success" />
            <StatTile label="Last backup" value={d.lastBackup.ageHours == null ? 'None yet' : `${d.lastBackup.ageHours} h ago`} sub={BACKUP[d.lastBackup.status]} icon={d.lastBackup.status === 'ok' ? 'checkmark-circle' : 'warning'} tone={d.lastBackup.status === 'ok' ? 'success' : d.lastBackup.status === 'stale' ? 'warning' : 'danger'} />
            <StatTile label="Open errors, 24 hours" value={d.errorCount.toLocaleString('en-IN')} icon={d.errorCount ? 'warning' : 'checkmark-circle'} tone={d.errorCount ? 'warning' : 'success'} onPress={() => router.push('/p/system/observability/errors')} />
          </View>

          <Card>
            <Head>How it is set up</Head>
            <Fact label="Mode" raw>{d.summary.deploymentMode}</Fact>
            <Fact label="Files" raw>{d.summary.storageProvider}</Fact>
            <Fact label="Sign-in codes" raw>{d.summary.loginCodes}</Fact>
            <Fact label="Order messages by SMS" raw>{d.summary.smsProvider}</Fact>
            <Fact label="Order messages by WhatsApp" raw>{d.summary.whatsappProvider}</Fact>
            <Fact label="Email" raw>{d.summary.emailProvider}</Fact>
            <Txt v="small" color="muted">A restaurant with its own message connection uses that one instead.</Txt>
          </Card>

          <Card>
            <Head>Space on the server</Head>
            {use ? <Progress part={Math.min(1, use.usedPct / 100)} label={`${bytes(use.usedBytes)} of ${bytes(use.totalBytes)} used, ${bytes(use.freeBytes)} free`} /> : null}
            {disk.error && !disk.data ? <Txt color="danger">{disk.error.message}</Txt> : null}
            {report?.targets.map((x) => (
              <View key={x.key}>
                <Fact label={x.label}>{ran ? (x.cleared ? `${bytes(x.bytes)} freed` : 'Left as it was') : bytes(x.bytes)}</Fact>
                {x.note ? <Txt v="small" color="warning">{x.note}</Txt> : null}
              </View>
            ))}
            {report && <Fact label={ran ? 'Freed in total' : 'Can be freed in total'}>{bytes(report.totalBytes)}</Fact>}
            <Txt v="small" color="muted">Cleaning clears caches and logs only. Pictures, the database and the settings are never touched.</Txt>
            <Button kind="outline" icon="trash" title="Clean up" busy={busy === 'clean'} disabled={!disk.data} onPress={() => void clean()} />
          </Card>

          <Card>
            <Head>Connections to other services</Head>
            {d.integrations.length === 0 && <Txt color="muted">No restaurant has connected a service yet.</Txt>}
            {d.integrations.map((r) => (
              <View key={r.provider} style={{ gap: space.xs, paddingVertical: space.sm }}>
                <Txt v="strong" translate="no">{r.provider}</Txt>
                <Wrap>
                  <Badge text={`${r.connected} of ${r.count} connected`} tone={r.connected === r.count ? 'success' : 'neutral'} icon="link" />
                  {r.failed > 0 && <Badge text={`${r.failed} failed`} tone="danger" icon="alert-circle" />}
                </Wrap>
                <Txt v="small" color="muted">{r.lastTestedAt ? `Tested ${ago(r.lastTestedAt)}` : 'Never tested'}</Txt>
                {r.lastError ? <Txt v="small" color="danger" translate="no">{r.lastError}</Txt> : null}
              </View>
            ))}
          </Card>

          <Card>
            <Head>Latest errors</Head>
            {d.recentErrors.length === 0 && <Txt color="muted">No open errors in the last 24 hours.</Txt>}
            {d.recentErrors.map((e) => (
              <View key={e.id} style={{ gap: 2, paddingVertical: space.sm }}>
                <Wrap><Badge text={e.level === 'ERROR' ? 'Error' : e.level === 'WARN' ? 'Warning' : e.level} tone={e.level === 'ERROR' ? 'danger' : e.level === 'WARN' ? 'warning' : 'neutral'} icon="alert-circle" /><Txt v="small" color="muted">{ago(e.lastSeenAt)}</Txt></Wrap>
                <Txt v="small" color="muted" translate="no">{e.source}</Txt>
                <Txt translate="no" numberOfLines={3}>{e.message}</Txt>
              </View>
            ))}
            <Button kind="soft" icon="pulse" title="What is wrong now" onPress={() => router.push('/p/system/observability')} />
          </Card>
        </>
      )}
    </Screen>
  );
}
