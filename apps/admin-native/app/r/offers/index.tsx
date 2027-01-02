import { useState } from 'react';
import { View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useQuickActions } from '@/components/shell';
import { Badge, Card, Empty, Row, Screen, Txt, type IconName } from '@/components/ui';
import { usePromotions } from '@/components/offers/use-promotions';
import { comboMissing, happyReward, happyState, offerReward, offerState } from '@/lib/offers';
import { money } from '@/lib/format';
import { space } from '@/lib/theme';

/** Every kind of promotion, with what customers get right now. */
export default function OffersHome() {
  const router = useRouter();
  const load = usePromotions();
  const p = load.data;
  // The clock of the last answer: a render must not read the time.
  const [opened] = useState(() => Date.now());
  const now = Math.max(opened, load.at ?? 0);
  const go = (to: string) => () => router.push(to as Href);
  useQuickActions([
    { icon: 'pricetag-outline', label: 'New offer', onPress: go('/r/offers/offer') },
    { icon: 'time-outline', label: 'New happy hour', onPress: go('/r/offers/happy-hour') },
    { icon: 'layers-outline', label: 'New combo', onPress: go('/r/offers/combo') },
    { icon: 'gift-outline', label: 'New free gift', onPress: go('/r/offers/freebies?add=1') },
  ]);

  const offers = p?.offers.filter((o) => offerState(o, now) === 'running') ?? [];
  const happy = p?.happyHours.filter((r) => happyState(r, now) === 'running') ?? [];
  const gifts = p?.allowFreebies ? p.freebies.filter((f) => f.isActive && f.stock > 0) : [];
  const combos = p?.combos.filter((x) => x.isAvailable && comboMissing(x, p.dishes).length === 0) ?? [];
  const pairs = p?.crossSells.filter((x) => x.isActive && p.dishes.some((d) => d.id === x.suggestedItemId && d.isAvailable)) ?? [];

  const kinds: { icon: IconName; title: string; sub: string; to: string; count: number }[] = p ? [
    { icon: 'pricetag-outline', title: 'Offers', sub: 'Money off, free dishes, buy some get some', to: '/r/offers/list', count: offers.length },
    { icon: 'time-outline', title: 'Happy hours', sub: 'Lower prices at some hours', to: '/r/offers/happy-hours', count: happy.length },
    { icon: 'gift-outline', title: 'Free gifts', sub: p.allowFreebies ? 'A gift from an order amount' : 'Switched off in the settings', to: '/r/offers/freebies', count: gifts.length },
    { icon: 'layers-outline', title: 'Combos', sub: 'Dishes sold together for one price', to: '/r/offers/combos', count: combos.length },
    { icon: 'git-merge-outline', title: 'Goes well with', sub: 'What to suggest beside a dish', to: '/r/offers/pairs', count: pairs.length },
    { icon: 'ticket-outline', title: 'Coupons', sub: 'Codes and campaigns', to: '/r/coupons', count: p.others.coupons + p.others.campaigns },
    { icon: 'trophy-outline', title: 'Challenges', sub: 'Rewards for ordering again', to: '/r/challenges', count: p.others.challenges },
  ] : [];

  return (
    <Screen back title="Offers" load={load}>
      {p && (
        <>
          <Txt v="heading" accessibilityRole="header">Running now</Txt>
          {offers.length + happy.length + gifts.length === 0
            ? <Card><Empty icon="pricetag-outline" title="No offer runs now" body="Start one with the round button below, or open a kind of promotion." /></Card>
            : (
              <Card>
                {offers.slice(0, 4).map((o) => <Row key={o.id} raw icon="pricetag-outline" tone="success" title={o.name} right={<Reward text={offerReward(o)} />} onPress={go(`/r/offers/offer?id=${o.id}`)} />)}
                {happy.slice(0, 4).map((r) => <Row key={r.id} raw icon="time-outline" tone="info" title={r.name} right={<Reward text={happyReward(r)} />} onPress={go(`/r/offers/happy-hour?id=${r.id}`)} />)}
                {gifts.slice(0, 4).map((f) => <Row key={f.id} raw icon="gift-outline" tone="warning" title={f.name} right={<Reward text={`From ${money(f.minOrderAmount)}`} />} onPress={go(`/r/offers/freebies?id=${f.id}`)} />)}
              </Card>
            )}
          <Txt v="small" color="muted">An order gets either a coupon or offers, whichever saves the customer more.</Txt>
          <Txt v="heading" accessibilityRole="header" style={{ marginTop: space.sm }}>All kinds</Txt>
          <Card>
            {kinds.map((k) => <Row key={k.to} icon={k.icon} title={k.title} sub={k.sub} right={<Badge text={k.count === 0 ? 'None now' : `${k.count} now`} tone={k.count ? 'success' : 'neutral'} />} onPress={go(k.to)} />)}
          </Card>
        </>
      )}
    </Screen>
  );
}

const Reward = ({ text }: { text: string }) => <View style={{ maxWidth: '45%' }}><Badge text={text} /></View>;
