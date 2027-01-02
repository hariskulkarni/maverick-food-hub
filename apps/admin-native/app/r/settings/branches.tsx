import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Badge, Button, Card, Empty, Row, Screen, Txt } from '@/components/ui';
import { Note } from '@/components/menu/parts';
import { money } from '@/lib/format';
import { plural } from '@/lib/menu-rules';
import { useSettings, type Branch } from '@/lib/settings';
import { space } from '@/lib/theme';

export default function Branches() {
  const load = useSettings();
  const router = useRouter();
  const list = load.data?.branches ?? [];
  const off = list.filter((b) => b.noDelivery);
  return (
    <Screen title="Branch settings" back load={load} footer={<Button kind={list.length ? 'soft' : 'primary'} icon="add" title="Add a branch" onPress={() => router.push('/r/settings/new-branch' as never)} />}>
      {list.length === 0 && <Empty icon="business-outline" title="No branch yet" body="Add your first branch. Each branch has its own menu, riders and orders." />}
      {list.length > 1 && <Note tone="info">Customers see one branch on your restaurant page: the oldest one that takes orders and has dishes. They cannot choose another branch yet.</Note>}
      {off.length > 0 && (
        <Note>
          {off.length === 1 ? 'One branch is not on the map, so delivery orders are refused there. Set its map pin or draw a delivery zone. Pickup keeps working.' : `${off.length} branches are not on the map, so delivery orders are refused there. Set their map pin or draw a delivery zone. Pickup keeps working.`}
        </Note>
      )}
      {list.map((b) => <BranchCard key={b.id} b={b} onPress={() => router.push(`/r/settings/branch?id=${b.id}` as never)} />)}
      {list.length > 0 && <Row icon="pause-circle-outline" title="Stop or start orders for some time" onPress={() => router.push('/r/branches' as never)} />}
    </Screen>
  );
}

function BranchCard({ b, onPress }: { b: Branch; onPress: () => void }) {
  return (
    <Card onPress={onPress} label={`Settings of ${b.name}`}>
      <Txt v="heading" translate="no">{b.name}</Txt>
      <Txt v="small" color="muted" translate="no">{`${b.line1}, ${b.city}`}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Badge text={b.isActive ? 'Takes orders' : 'Takes no orders'} tone={b.isActive ? 'success' : 'neutral'} icon={b.isActive ? 'checkmark-circle' : 'pause-circle'} />
        {b.noDelivery && <Badge text="Not on the map" tone="warning" icon="location-outline" />}
        {(b.licence.needsAttention || b.licence.state === 'none') && <Badge text={b.licence.label} tone={b.licence.state === 'expired' ? 'danger' : 'warning'} icon="document-text-outline" />}
      </View>
      <Txt v="small" num>{`${plural(b.counts.menuItems, 'dish', 'dishes')} · ${plural(b.counts.orders, 'order', 'orders')} · ${plural(b.counts.riders, 'rider', 'riders')}`}</Txt>
      <Txt v="small" color="muted" num>{`Delivery ${money(b.baseDeliveryFee)}, then ${money(b.perKmDeliveryFee)} per km · Tax ${b.taxRatePct}%`}</Txt>
    </Card>
  );
}
