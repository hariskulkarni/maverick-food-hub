import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Badges, useTableFile } from '@/components/fleet/parts';
import { CallButton } from '@/components/riders/parts';
import { PhoneStatus } from '@/components/riders/phone-status';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, Screen, SearchField, Sheet, Txt, type IconName } from '@/components/ui';
import { todayIst } from '@/lib/fleet';
import { ageText } from '@/lib/map-core';
import { useNow } from '@/lib/map-data';
import { batteryLow, type DeviceHealth, type DeviceReason } from '@/lib/map-device';
import { space, useTheme, type Tone } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Phone { riderId: string; name: string; phone: string | null; isTest: boolean; state: 'live' | 'late' | 'lost' | 'off_duty'; autoOffline: boolean; seenAt: string | null; fixAt: string | null; device: DeviceHealth | null; reason: DeviceReason | null }
const STATE: Record<Phone['state'], { text: string; tone: Tone; icon: IconName }> = {
  live: { text: 'Live', tone: 'success', icon: 'radio-button-on' }, late: { text: 'Signal late', tone: 'warning', icon: 'time' }, lost: { text: 'Signal lost', tone: 'danger', icon: 'cloud-offline' }, off_duty: { text: 'Off duty', tone: 'neutral', icon: 'moon' },
};
const FILTERS: { id: string; label: string; match: (r: Phone) => boolean }[] = [
  { id: 'all', label: 'All', match: () => true },
  { id: 'help', label: 'Needs help', match: (r) => !!r.reason },
  { id: 'duty', label: 'On duty', match: (r) => r.state !== 'off_duty' },
  { id: 'quiet', label: 'Signal late or lost', match: (r) => r.state === 'late' || r.state === 'lost' },
  { id: 'battery', label: 'Low battery', match: (r) => r.state !== 'off_duty' && batteryLow(r.device) },
  { id: 'app', label: 'Old app', match: (r) => !!r.device?.outdated },
];

export default function Phones() {
  const { c } = useTheme();
  const router = useRouter();
  const load = useLoad<{ now: number; rows: Phone[] }>('/api/app/admin/fleet/phones', { everyMs: 30_000, on: 'riders' });
  const files = useTableFile();
  // The clock of the server: a wrong phone clock must not make a rider look silent.
  const now = useNow() + (load.data && load.at ? load.data.now - load.at : 0);
  const [filter, setFilter] = useState('all');
  const [text, setText] = useState('');
  const [openId, setOpen] = useState<string | null>(null);
  const all = load.data?.rows ?? [];
  const q = text.trim().toLowerCase();
  const rows = all.filter((r) => FILTERS.find((f) => f.id === filter)!.match(r) && (!q || `${r.name} ${r.phone ?? ''}`.toLowerCase().includes(q)));
  const open = all.find((r) => r.riderId === openId);
  useQuickActions([{ icon: 'download', label: 'Download the list', onPress: () => void files.get('/api/platform/riders/devices/export', `flavrly-rider-phones-${todayIst()}.csv`) }]);

  return (
    <Screen back title="Phones of riders" load={load} scroll={false}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={setText} placeholder="Name or phone" /></View>
        <Chips<string> value={filter} onChange={setFilter} items={FILTERS.map((f) => ({ id: f.id, label: f.label, count: all.filter(f.match).length }))} />
      </>}>
      <FlashList data={rows} extraData={now} keyExtractor={(r) => r.riderId} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={<Txt v="small" color="muted" style={{ paddingBottom: space.md }}>The status explains why a phone is silent. It never lowers pay or rating.</Txt>}
        ListEmptyComponent={<Empty icon="phone-portrait-outline" title="No riders to show" />}
        renderItem={({ item: r }) => (
          <Card onPress={() => setOpen(r.riderId)} label={`${r.name}, ${STATE[r.state].text}`}>
            <Txt v="heading" translate="no">{r.name}</Txt>
            <Badges>
              <Badge text={STATE[r.state].text} tone={STATE[r.state].tone} icon={STATE[r.state].icon} />
              {r.isTest && <Badge text="Test" tone="warning" />}
            </Badges>
            {r.autoOffline && <Txt v="small" color="warning">Set off duty because the app went silent</Txt>}
            {r.reason && <Txt v="small" color="warning">{r.reason.text}</Txt>}
            <Txt v="small" color="muted">{r.seenAt ? `Last contact ${ageText(r.seenAt, now)}` : 'No contact yet'}</Txt>
            <Txt v="small" color="muted">{r.fixAt ? `Last position ${ageText(r.fixAt, now)}` : 'No position yet'}</Txt>
          </Card>
        )} />
      <Sheet open={!!open} onClose={() => setOpen(null)} title="Phone of this rider">
        {open && (
          <>
            <Txt v="title" translate="no">{open.name}</Txt>
            <CallButton phone={open.phone} />
            <PhoneStatus rider={{ id: open.riderId, name: open.name, phone: open.phone, vehicle: null, state: 'off', live: null, device: open.device, reason: open.reason }} now={now} />
            <Button kind="outline" icon="analytics" title="Work and phone history" onPress={() => { setOpen(null); router.push(`/p/fleet/insights/${open.riderId}` as never); }} />
          </>
        )}
      </Sheet>
      {files.sheet}
    </Screen>
  );
}
