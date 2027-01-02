import { useRouter } from 'expo-router';
import { Head } from '@/components/people/parts';
import { Card, Empty, Row, Screen, Txt } from '@/components/ui';
import type { Groups } from '@/components/setup/types';
import { useLoad } from '@/lib/use-load';

export default function RestaurantGroups() {
  const router = useRouter();
  const load = useLoad<Groups>('/api/platform/restaurants/groups');
  const open = (id: string) => router.push(`/p/setup/restaurant/${id}`);
  return (
    <Screen title="Groups" back load={load}>
      <Txt color="muted">A group is one main restaurant with outlets under it. To put a restaurant in a group, or take it out, open that restaurant here or in the list before.</Txt>
      {load.data?.groups.length === 0 && <Empty icon="git-network-outline" title="No groups yet" />}
      {load.data?.groups.map((g) => (
        <Card key={g.id}>
          <Head>{g.name}</Head>
          <Row title="Main restaurant" icon="star" onPress={() => open(g.id)} />
          {g.children.map((x) => <Row key={x.id} raw title={x.name} icon="storefront" onPress={() => open(x.id)} />)}
        </Card>
      ))}
    </Screen>
  );
}
