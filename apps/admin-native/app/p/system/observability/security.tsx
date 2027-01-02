import { useRouter } from 'expo-router';
import { Head } from '@/components/people/parts';
import { count } from '@/components/system/rules';
import { Line, Nothing, Tiles, useWatch, useWatchActions, Watch } from '@/components/system/watch';
import { Button, Card, StatTile } from '@/components/ui';
import { ago } from '@/lib/format';

interface Answer {
  logins: { failed: number; lockouts: number; breakGlass: number; reasons: { reason: string; count: number }[] };
  twoFactor: { failures: number; resets: number; recoveryCodesUsed?: number }; passwordResets: number; unauthenticated401: number;
  superAdmin: { byAction: { action: string; count: number }[]; recent: { id: string; action: string; entityType: string; entityId: string | null; createdAt: string }[] };
  denials: { route: string; role: string; count: number }[]; rateLimited: { route: string; count: number }[];
  webhooks: { rejects: { kind: string; source: string; detail: string; count: number }[]; processingErrors: { provider: string; count: number }[] };
}
const sum = (rows: { count: number }[]) => count(rows.reduce((s, r) => s + r.count, 0));

export default function SignIns() {
  const router = useRouter();
  const load = useWatch<Answer>('security?range={range}');
  const log = () => router.push('/p/system/audit');
  useWatchActions([{ icon: 'list', label: 'Audit log', onPress: log }, { icon: 'shield-half', label: 'Platform security', onPress: () => router.push('/p/system/security') }]);
  const d = load.data;
  return (
    <Watch title="Sign-ins and refusals" load={load}>
      {d && (
        <>
          <Tiles>
            <StatTile label="Emergency sign-ins" value={count(d.logins.breakGlass)} icon={d.logins.breakGlass ? 'alert-circle' : 'checkmark-circle'} tone={d.logins.breakGlass ? 'danger' : 'success'} />
            <StatTile label="Locked accounts" value={count(d.logins.lockouts)} icon={d.logins.lockouts ? 'warning' : 'checkmark-circle'} tone={d.logins.lockouts ? 'warning' : 'success'} />
            <StatTile label="Failed sign-ins" value={count(d.logins.failed)} icon="key" tone={d.logins.failed > 20 ? 'warning' : 'neutral'} />
            <StatTile label="Wrong two-step codes" value={count(d.twoFactor.failures)} sub={`${d.twoFactor.resets} set up again, ${d.twoFactor.recoveryCodesUsed ?? 0} recovery codes used`} />
            <StatTile label="New passwords" value={count(d.passwordResets)} />
            <StatTile label="Not allowed (403)" value={sum(d.denials)} sub={`${count(d.unauthenticated401)} without sign-in (401)`} />
            <StatTile label="Too many tries (429)" value={sum(d.rateLimited)} />
          </Tiles>
          <Card>
            <Head>Why sign-ins failed</Head>
            {d.logins.reasons.length === 0 && <Nothing>No failed sign-ins in this time.</Nothing>}
            {d.logins.reasons.map((r) => <Line key={r.reason} text={r.reason.replace(/_/g, ' ')} value={count(r.count)} />)}
          </Card>
          <Card>
            <Head>Not allowed, by route and role</Head>
            {d.denials.length === 0 && <Nothing>Nobody was refused in this time.</Nothing>}
            {d.denials.map((r) => <Line key={`${r.route}|${r.role}`} text={`${r.route}\n${r.role}`} value={count(r.count)} />)}
          </Card>
          <Card>
            <Head>Too many tries, by route</Head>
            {d.rateLimited.length === 0 && <Nothing>None in this time.</Nothing>}
            {d.rateLimited.map((r) => <Line key={r.route} text={r.route} value={count(r.count)} />)}
          </Card>
          <Card>
            <Head>Messages of other services that were refused</Head>
            {d.webhooks.rejects.length + d.webhooks.processingErrors.length === 0 && <Nothing>None in this time.</Nothing>}
            {d.webhooks.rejects.map((w, i) => <Line key={i} text={w.source} sub={w.kind === 'webhook_sig' ? `Signature: ${w.detail}` : `HTTP ${w.detail}`} value={count(w.count)} />)}
            {d.webhooks.processingErrors.map((w) => <Line key={w.provider} text={w.provider} sub="Arrived, but could not be handled" value={count(w.count)} />)}
          </Card>
          <Card>
            <Head>What super admins did</Head>
            {d.superAdmin.recent.length === 0 && <Nothing>Nothing in this time.</Nothing>}
            {d.superAdmin.byAction.map((a) => <Line key={a.action} text={a.action} value={count(a.count)} />)}
          </Card>
          {d.superAdmin.recent.length > 0 && (
            <Card>
              <Head>The latest steps</Head>
              {d.superAdmin.recent.map((r) => <Line key={r.id} text={`${r.action}\n${r.entityType}${r.entityId ? ` ${r.entityId.slice(0, 10)}…` : ''}`} sub={ago(r.createdAt)} value="" />)}
            </Card>
          )}
          <Button kind="outline" icon="list" title="Open the audit log" onPress={log} />
        </>
      )}
    </Watch>
  );
}
