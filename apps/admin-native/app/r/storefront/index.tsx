import { Linking, Share } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useStorefront } from '@/components/storefront/use';
import { Button, Card, Row, Screen, Txt, useFeedback, type IconName } from '@/components/ui';

const ROWS: { icon: IconName; title: string; sub: string; to: Href }[] = [
  { icon: 'color-palette-outline', title: 'Design', sub: 'Banner, news line, story, colours, extra parts', to: '/r/storefront/design' },
  { icon: 'list-outline', title: 'Order of the menu', sub: 'Categories, dishes and recommended dishes', to: '/r/storefront/categories' },
  { icon: 'restaurant-outline', title: 'Menu', sub: 'Dishes, prices and photos', to: '/r/menu' },
  { icon: 'flame-outline', title: 'Kitchen and KOT', sub: 'Sounds, kitchen screen and the printed ticket', to: '/r/storefront/kitchen' },
  { icon: 'link-outline', title: 'Connected services', sub: 'Payments, messages and other services', to: '/r/storefront/integrations' },
];

export default function Storefront() {
  const load = useStorefront();
  const router = useRouter();
  const { toast } = useFeedback();
  const url = load.data?.url;
  return (
    <Screen title="Storefront" sub={load.data?.name} back load={load}>
      {url && (
        <Card>
          <Txt v="heading">Your page for customers</Txt>
          <Txt v="small" color="muted" translate="no">{url}</Txt>
          <Button kind="soft" icon="eye-outline" title="See it as a customer" onPress={() => void Linking.openURL(url).catch(() => toast('The phone could not open it.', 'danger'))} />
          <Button kind="outline" icon="share-social-outline" title="Share the address" onPress={() => void Share.share({ message: url })} />
        </Card>
      )}
      <Card>{ROWS.map((r) => <Row key={r.title} icon={r.icon} title={r.title} sub={r.sub} onPress={() => router.push(r.to)} />)}</Card>
    </Screen>
  );
}
