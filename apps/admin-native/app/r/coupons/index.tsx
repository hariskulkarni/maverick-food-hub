import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Bar, Line, ListScreen, useRun } from '@/components/coupons/parts';
import { Badge, Button, Card, Empty, Tap, Toggle, Txt, useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { couponLook, couponOff, period, plainDescription, ruleOf, times, welcomeBody, welcomeCode, type Coupon } from '@/lib/coupons';
import { money } from '@/lib/format';
import { useSession } from '@/lib/session';
import { space, TOUCH, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface List { coupons: Coupon[] }

export default function Coupons() {
  const router = useRouter();
  const { me } = useSession();
  const { toast } = useFeedback();
  const { busy, run } = useRun();
  const load = useLoad<List>('/api/admin/coupons', { everyMs: 60_000 });
  const list = load.data?.coupons ?? [];
  const shop = me?.restaurants.find((r) => r.id === me.activeRestaurantId);
  const first = shop ? welcomeCode(shop.name) : null;

  const welcome = () => run('welcome', async () => {
    const make = (code: string) => api('/api/admin/coupons', { json: welcomeBody(code) });
    try { await make(first!); } catch (e) {
      // Another restaurant starts with the same name.
      if (!(e instanceof ApiError && e.status === 409)) throw e;
      await make(`${first}-${shop!.id.slice(-4).toUpperCase()}`);
    }
    toast('Coupon created');
  }, true).then(load.reload);
  async function setOn(c: Coupon, isActive: boolean) {
    const put = (on: boolean) => load.mutate((d) => ({ coupons: d.coupons.map((x) => (x.id === c.id ? { ...x, isActive: on } : x)) }));
    put(isActive);
    if (!(await run(c.id, () => api(`/api/admin/coupons/${c.id}`, { method: 'PATCH', json: { isActive } })))) put(!isActive);
    await load.reload();
  }

  return (
    <ListScreen title="Coupons" sub="They work at every branch" load={load} rows={list}
      footer={<Button title="New coupon" icon="add" onPress={() => router.push('/r/coupons/edit')} />}
      empty={<Empty icon="pricetag-outline" title="No coupons yet." body={first ? `${first} gives every new customer ₹50 off their first order (min ₹250). Edit it any time after.` : undefined}
        action={first ? <Button kind="soft" icon="sparkles" title="Create this coupon" busy={busy === 'welcome'} onPress={() => void welcome()} style={{ marginTop: space.sm }} /> : undefined} />}
      render={(c) => <CouponCard c={c} busy={busy === c.id} onOpen={() => router.push({ pathname: '/r/coupons/edit', params: { id: c.id } })} onToggle={(v) => void setOn(c, v)} />} />
  );
}

function CouponCard({ c, busy, onOpen, onToggle }: { c: Coupon; busy: boolean; onOpen: () => void; onToggle: (v: boolean) => void }) {
  const { c: color } = useTheme();
  const look = couponLook(c);
  const { rule, n } = ruleOf(c.description);
  const words = plainDescription(c.description);
  return (
    <Card>
      <Tap onPress={onOpen} accessibilityLabel={`Open the coupon ${c.code}`} style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt v="heading" translate="no">{c.code}</Txt>
          <Txt v="strong" color="primary">{couponOff(c)}</Txt>
          {words ? <Txt v="small" color="muted" translate="no" numberOfLines={2}>{words}</Txt> : null}
        </View>
        <Ionicons name="chevron-forward" size={18} color={color.muted} />
      </Tap>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Badge text={look.label} tone={look.tone} />
        {rule === 'FIRST_ORDER' && <Badge text="First order only" />}
        {rule === 'AFTER' && <Badge text={`After ${n} orders`} />}
      </View>
      <Line label="Min order" value={Number(c.minOrderAmount) ? money(c.minOrderAmount) : '—'} />
      <Line label="Each customer" value={times(c.perUserLimit)} />
      <Line label="Valid" value={period(c.validFrom, c.validTo)} />
      <Line label="Used" value={c.usageLimit ? `${c.usedCount} of ${c.usageLimit}` : `${c.usedCount}, no limit`} />
      {c.usageLimit ? <Bar part={c.usedCount / c.usageLimit} /> : null}
      <Toggle title="Active" sub="Inactive coupons aren't applied at checkout." value={c.isActive} disabled={busy} onChange={onToggle} />
    </Card>
  );
}
