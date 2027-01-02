import { View } from 'react-native';
import { Head, Wrap } from '@/components/people/parts';
import { count, messageTone, pct } from '@/components/system/rules';
import { Line, Nothing, State, Tiles, useWatch, useWatchActions, Watch } from '@/components/system/watch';
import { Card, StatTile, Txt } from '@/components/ui';
import { ago } from '@/lib/format';
import { space } from '@/lib/theme';

interface Answer {
  production: boolean; mock: { channelsUsingMock: string[]; problem: boolean };
  channels: { channel: string; provider: string; sent: number; failed: number; queued: number; failureRate: number | null; mockSends: number }[];
  templates: { template: string; sent: number; failed: number }[];
  failureReasons: { channel: string; reason: string; count: number; lastAt: string }[];
}

export default function Messages() {
  const load = useWatch<Answer>('notifications?range={range}');
  useWatchActions();
  const d = load.data;
  return (
    <Watch title="Messages" load={load}>
      {d && (
        <>
          {d.mock.channelsUsingMock.length > 0 && (
            <Card tone={d.mock.problem ? 'danger' : 'warning'}>
              <Txt v="strong" color={d.mock.problem ? 'danger' : 'warning'}>{d.mock.problem ? 'These messages are not delivered' : 'These messages are only written down'}</Txt>
              <Txt translate="no">{d.mock.channelsUsingMock.join(', ')}</Txt>
              <Txt v="small">{d.mock.problem ? 'This is the live site, but no real provider is set up for them. Customers and riders get nothing.' : 'That is normal on a practice site.'}</Txt>
            </Card>
          )}
          <Tiles>
            {d.channels.map((c) => {
              const tone = messageTone(c.failureRate, c.provider === 'mock' && d.production);
              return <StatTile key={c.channel} label={`${c.channel} · ${c.provider}`} value={count(c.sent + c.failed)} sub={c.mockSends ? `${pct(c.failureRate)} failed, ${c.mockSends} only written down` : `${pct(c.failureRate)} failed`} icon={tone === 'neutral' ? 'chatbox' : 'warning'} tone={tone} />;
            })}
          </Tiles>
          <Card>
            <Head>Why messages failed</Head>
            {d.failureReasons.length === 0 && <Nothing>No message failed in this time.</Nothing>}
            {d.failureReasons.map((r, i) => (
              <View key={i} style={{ gap: 2, paddingVertical: space.sm }}>
                <Wrap><State status="FAILED" label={r.channel} /><Txt v="small" color="muted">{`${r.count} times, the last ${ago(r.lastAt)}`}</Txt></Wrap>
                <Txt translate="no">{r.reason}</Txt>
              </View>
            ))}
          </Card>
          <Card>
            <Head>By message</Head>
            {d.templates.length === 0 && <Nothing>No messages in this time.</Nothing>}
            {d.templates.map((t) => <Line key={t.template} text={t.template} value={count(t.sent)} sub={`${count(t.failed)} failed (${pct(t.sent + t.failed ? t.failed / (t.sent + t.failed) : null, 0)})`} tone={t.failed ? 'danger' : undefined} />)}
          </Card>
          <Txt v="small" color="muted">The provider here is the one of Flavrly. A restaurant with its own message connection may use another one.</Txt>
        </>
      )}
    </Watch>
  );
}
