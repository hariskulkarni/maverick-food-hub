import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Card, Empty, Row, Screen, SearchField, Txt, type IconName } from '@/components/ui';
import { Note } from '@/components/menu/parts';
import { t, useLang } from '@/lib/i18n';
import { plural } from '@/lib/menu-rules';
import { useSettings } from '@/lib/settings';
import { space } from '@/lib/theme';

/** `words`: what people call it, beside the title. */
interface Item { icon: IconName; title: string; now?: string; path: string; words: string; warn?: boolean }

export default function SettingsHome() {
  const load = useSettings();
  const router = useRouter();
  useLang();
  const [q, setQ] = useState('');
  const d = load.data;
  const groups = useMemo((): [string, Item[]][] => {
    if (!d) return [];
    const r = d.restaurant;
    const o = d.orderFlow;
    const expired = d.branches.filter((b) => b.licence.needsAttention).length;
    const on = (v: boolean) => (v ? 'on' : 'off');
    return [
      ['Your restaurant', [
        { icon: 'storefront-outline', title: 'Name, logo and contact', now: [r.name, r.contactPhone].filter(Boolean).join(', '), path: 'profile', words: 'cuisine photo cover email phone description tagline branding' },
        { icon: 'image-outline', title: 'Top photo and logo style', path: 'look', words: 'hero cover shape banner size' },
        { icon: 'color-palette-outline', title: 'Colours of your page', now: d.storefront.branding.accentColor, path: '/r/storefront/design', words: 'color theme brand' },
        { icon: 'qr-code-outline', title: 'Link, QR code and announcement', now: d.storefront.announcement.enabled ? d.storefront.announcement.text : undefined, path: 'page-link', words: 'share print scan banner website' },
        { icon: 'receipt-outline', title: 'Business name, GSTIN and PAN', path: 'tax', words: 'tax gst legal company' },
      ]],
      ['Branches and delivery', [
        { icon: 'business-outline', title: 'Branches', now: expired ? `Food licence needs attention at ${plural(expired, 'branch', 'branches')}` : plural(d.branches.length, 'branch', 'branches'), warn: expired > 0, path: 'branches', words: 'address pin location opening hours fssai licence license delivery charge fee tax packing radius outlet' },
        { icon: 'map-outline', title: 'Delivery zones', path: 'zones', words: 'area map pincode radius distance charge geojson kml' },
      ]],
      ['Orders and reviews', [
        { icon: 'git-branch-outline', title: 'How orders work', now: `Accept by itself: ${on(o.autoAcceptOrders)}. Pickup: ${on(o.selfPickupEnabled)}. Dine-in: ${on(o.dineInEnabled)}.`, path: 'order-flow', words: 'auto accept scheduled later pickup table reservation deposit freebies gifts' },
        { icon: 'star-outline', title: 'Reviews', path: 'reviews', words: 'google rating reply ai alert digest template feedback' },
        { icon: 'mail-outline', title: 'Messages sent', path: '/r/storefront/messages', words: 'sms whatsapp email notification log failed' },
      ]],
      ['Connections', [
        { icon: 'link-outline', title: 'Connected services', path: '/r/storefront/integrations', words: 'payment razorpay sms whatsapp email integrations keys google' },
        { icon: 'flame-outline', title: 'Kitchen and KOT', path: '/r/storefront/kitchen', words: 'printer ticket sound screen' },
      ]],
      ['People and setup', [
        { icon: 'people-outline', title: 'Team', path: '/r/team', words: 'staff kitchen manager access login password remove' },
        { icon: 'rocket-outline', title: 'Setup guide', path: 'setup', words: 'onboarding start go live checklist' },
      ]],
    ];
  }, [d]);
  const find = q.trim().toLowerCase();
  const shown = groups.map(([name, items]) => [name, items.filter((i) => !find || `${i.title} ${t(i.title)} ${i.words}`.toLowerCase().includes(find))] as const).filter(([, items]) => items.length);
  const attention = d?.branches.filter((b) => b.licence.needsAttention) ?? [];

  return (
    <Screen title="Settings" back load={load} top={<View style={{ paddingHorizontal: space.lg }}><SearchField value={q} onChangeText={setQ} placeholder="Search settings" /></View>}>
      {!find && attention.map((b) => <Note key={b.id} tone={b.licence.state === 'expired' ? 'danger' : 'warning'}>{`${b.name}: ${b.licence.label}`}</Note>)}
      {shown.map(([name, items]) => (
        <Card key={name}>
          <Txt v="heading">{name}</Txt>
          {items.map((i) => <Row key={i.path} icon={i.icon} tone={i.warn ? 'warning' : 'neutral'} title={i.title} sub={i.now} onPress={() => router.push((i.path.startsWith('/') ? i.path : `/r/settings/${i.path}`) as never)} />)}
        </Card>
      ))}
      {d && !shown.length && <Empty icon="search" title="Nothing found" body="Try another word." />}
    </Screen>
  );
}
