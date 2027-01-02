import { View } from 'react-native';
import { Heading, Line, Tiles, useForm, useRun } from '@/components/coupons/parts';
import { Note } from '@/components/menu/parts';
import { Badge, Button, Card, Field, Screen, StatTile, Toggle, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { confirmOwner } from '@/lib/app-lock';
import { bonusBody, bonusDraft, bonusErrors, bonusSums, grantLook, type Bonus, type Grant } from '@/lib/coupons-rewards';
import { num } from '@/lib/coupons';
import { day, money } from '@/lib/format';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

export default function SignupBonus() {
  const load = useLoad<Bonus>('/api/app/admin/rewards/signup-bonus');
  // A saved change gives the form its new start.
  if (!load.data) return <Screen title="Signup bonus" back load={load} />;
  return <Form key={JSON.stringify(load.data.config)} load={load} data={load.data} />;
}

function Form({ load, data }: { load: ReturnType<typeof useLoad<Bonus>>; data: Bonus }) {
  const { ask, toast } = useFeedback();
  const { busy, run } = useRun();
  const { d, put, err, ok, dirty } = useForm(bonusDraft(data.config), bonusErrors);
  const sums = bonusSums(d);
  const s = data.stats;

  /** A fresh unlock, then the question that names the amount. */
  async function sure(title: string, q: Parameters<typeof ask>[0]) {
    const no = await confirmOwner(title);
    if (no !== null) { if (no) toast(no, 'danger'); return null; }
    return ask(q);
  }
  async function save() {
    if (!ok()) return;
    if (d.active || data.config.isActive) {
      const q = d.active
        ? { title: `Give each new customer up to ${money(sums.most)}?`, body: `Up to ${money(sums.perOrder)} on each of ${sums.orders} orders, from the next sign-up on. Bonuses already given keep their terms.`, yes: 'Save' }
        : { title: 'Stop the signup bonus?', body: 'New customers get no bonus from now on. Bonuses already given keep their terms.', yes: 'Stop the bonus', danger: true };
      if ((await sure('Change the signup bonus', q)) === null) return;
    }
    await run('save', async () => { await api('/api/platform/signup-bonus', { method: 'PUT', json: bonusBody(d, data.config.deviceCheckEnabled) }); toast('Signup bonus saved'); });
    await load.reload();
  }
  async function revoke(g: Grant) {
    const who = g.user.name ?? g.user.phone ?? g.user.email ?? 'this customer';
    const left = Math.max(0, Number(g.totalAmount) - Number(g.usedAmount));
    const reason = await sure('Revoke a signup bonus', { title: `Revoke the bonus of ${who}?`, body: `${money(left)} is taken back. This cannot be undone. The reason is saved in the audit log and in the note of the customer's bonus.`, yes: 'Revoke', danger: true, reason: { label: 'Reason', min: 2, max: 500 } });
    if (reason === null) return;
    await run(g.id, async () => {
      const r = await api<{ voidedAmount: number }>(`/api/platform/signup-bonus/grants/${g.id}/revoke`, { json: { reason } });
      toast(r.voidedAmount > 0 ? `Revoked. ${money(r.voidedAmount)} was taken back.` : 'Bonus revoked');
    });
    await load.reload();
  }

  return (
    <Screen title="Signup bonus" back load={load} footer={<Button title="Save signup bonus" busy={busy === 'save'} disabled={!!busy || !dirty} onPress={() => void save()} />}>
      <Card tone={data.config.isActive ? 'success' : undefined}>
        <Badge text={data.config.isActive ? 'On now' : 'Off now'} tone={data.config.isActive ? 'success' : 'neutral'} icon={data.config.isActive ? 'checkmark' : 'pause'} />
        <Toggle title="Give new customers a bonus" sub={d.active !== data.config.isActive ? 'Not saved yet. Press Save below.' : 'A credit that they use over their first orders. Changes count for new sign-ups only.'} value={d.active} onChange={(active) => put({ active })} />
      </Card>

      <Heading>Last 30 days</Heading>
      <Tiles>
        <StatTile icon="gift" tone="primary" label="Bonuses given" value={s.grantsIssued.toLocaleString('en-IN')} />
        <StatTile icon="cash" tone="primary" label="Credit given" value={money(s.totalCredited)} />
        <StatTile icon="cart" tone="success" label="Credit used" value={money(s.totalUsed)} />
        <StatTile icon="arrow-undo" tone={s.revokedCount ? 'warning' : 'neutral'} label="Revoked" value={s.revokedCount.toLocaleString('en-IN')} />
        <StatTile icon="shield" tone={s.refusedCount ? 'warning' : 'neutral'} label="Refused" value={s.refusedCount.toLocaleString('en-IN')} sub="Stopped by the checks below" />
      </Tiles>

      <Heading>Bonus amount</Heading>
      <Field label="Total credit (₹)" value={d.total} error={err('total')} onChangeText={(total) => put({ total })} keyboardType="decimal-pad" hint="All that one customer gets over their first orders." />
      <Field label="Across how many orders" value={d.orders} error={err('orders')} onChangeText={(orders) => put({ orders })} keyboardType="number-pad" hint="1 to 20 delivered orders." />
      <Field label="Most per order (₹)" value={d.cap} error={err('cap')} onChangeText={(cap) => put({ cap })} keyboardType="decimal-pad" hint="Leave empty to divide the total by the orders." />
      <Card tone="info">
        <Txt v="strong" num>{`${money(sums.perOrder)} per order × ${sums.orders} orders = ${money(sums.most)}`}</Txt>
        <Txt v="small">The most one customer can get.</Txt>
        {num(d.cap) > 0 && sums.lost > 0 && <Txt v="small" color="warning">{`${money(sums.lost)} of the credit can never be used with this limit per order.`}</Txt>}
      </Card>
      <Field label="Min order (₹)" value={d.min} error={err('min')} onChangeText={(min) => put({ min })} keyboardType="decimal-pad" hint="Leave empty for no minimum." />
      <Field label="Validity (days)" value={d.days} error={err('days')} onChangeText={(days) => put({ days })} keyboardType="number-pad" hint="0 to 730 days after sign-up. 0 means it never expires." />

      <Heading>Abuse prevention</Heading>
      <Card>
        <Toggle title="Phone" sub="Refuse if same phone already received a grant" value={d.phone} onChange={(phone) => put({ phone })} />
        <Toggle title="IP address" sub="Refuse if same IP already received a grant (rejects shared coffee-shop wifi)" value={d.ip} onChange={(ip) => put({ ip })} />
      </Card>
      <Note tone="neutral">A refused customer can still sign up, only without the bonus. The audit log keeps every refusal.</Note>

      <Heading>Recent grants</Heading>
      {data.recentGrants.length === 0 && <Card><Txt color="muted">No grants issued yet.</Txt></Card>}
      {data.recentGrants.map((g) => <GrantCard key={g.id} g={g} busy={busy === g.id} locked={!!busy} onRevoke={() => void revoke(g)} />)}
    </Screen>
  );
}

function GrantCard({ g, busy, locked, onRevoke }: { g: Grant; busy: boolean; locked: boolean; onRevoke: () => void }) {
  const look = grantLook(g);
  const contact = g.user.phone ?? g.user.email;
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <Txt v="strong" translate="no">{g.user.name ?? contact ?? '—'}</Txt>
          {g.user.name && contact ? <Txt v="small" color="muted" translate="no">{contact}</Txt> : null}
        </View>
        <Badge text={look.label} tone={look.tone} />
      </View>
      <Line label="Used" value={`${money(g.usedAmount)} of ${money(g.totalAmount)}`} />
      <Line label="Orders left" value={String(g.remainingOrders)} />
      <Line label="Given on" value={day(g.createdAt)} />
      <Line label="Expires" value={g.expiresAt ? day(g.expiresAt) : 'Never'} />
      {!g.revokedAt && <Button small kind="outline" icon="arrow-undo-outline" title="Revoke" style={{ minHeight: 48 }} busy={busy} disabled={locked} onPress={onRevoke} />}
    </Card>
  );
}
