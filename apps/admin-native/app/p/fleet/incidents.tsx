import { useState } from 'react';
import { Linking, RefreshControl, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { FlashList } from '@shopify/flash-list';
import { Badges } from '@/components/fleet/parts';
import { ChoiceSheet, FormSheet, Note, Segments } from '@/components/menu/parts';
import { CallButton, Fact, saidBy } from '@/components/riders/parts';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, Field, Screen, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { words } from '@/lib/fleet';
import { dayClock } from '@/lib/format';
import { picture } from '@/lib/menu';
import { useSession } from '@/lib/session';
import { radius, space, useTheme, type Tone } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

type Status = 'OPEN' | 'UNDER_REVIEW' | 'RESOLVED' | 'CLOSED';
interface Incident { id: string; assignmentId: string | null; type: string; status: Status; description: string; lat: number | null; lng: number | null; photoUrl: string | null; resolution: string | null; createdAt: string; rider: { name: string | null; phone: string | null } }
interface Answer { incidents: Incident[]; counts: { open: number; review: number; resolved: number } }
const STATUS: Record<Status, { text: string; tone: Tone }> = { OPEN: { text: 'Open', tone: 'warning' }, UNDER_REVIEW: { text: 'Under review', tone: 'info' }, RESOLVED: { text: 'Resolved', tone: 'success' }, CLOSED: { text: 'Closed', tone: 'neutral' } };
const IDS = Object.keys(STATUS) as Status[];
const TYPES = ['ACCIDENT', 'HARASSMENT', 'VEHICLE_BREAKDOWN', 'THEFT', 'UNSAFE_LOCATION', 'CUSTOMER_DISPUTE', 'OTHER'];
const LIMIT = 500;

export default function Incidents() {
  const { c } = useTheme();
  const { me } = useSession();
  const load = useLoad<Answer>('/api/app/admin/fleet/incidents', { everyMs: 15_000, on: 'riders' });
  const [status, setStatus] = useState<Status | 'ALL'>('ALL');
  const [type, setType] = useState('');
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState<Incident | null>(null);
  const all = load.data?.incidents ?? [];
  const n = load.data?.counts;
  const rows = all.filter((i) => (status === 'ALL' || i.status === status) && (!type || i.type === type));
  useQuickActions([{ icon: 'funnel', label: 'Kind of report', onPress: () => setPicking(true) }]);

  return (
    <Screen back title="Reports from riders" load={load} scroll={false}
      top={<Chips<Status | 'ALL'> value={status} onChange={setStatus} items={[{ id: 'ALL', label: 'All' }, ...IDS.map((id) => ({ id, label: STATUS[id].text, count: id === 'OPEN' ? n?.open : id === 'UNDER_REVIEW' ? n?.review : undefined }))]} />}>
      <FlashList data={rows} keyExtractor={(i) => i.id} onScroll={onQuickScroll} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={
          <View style={{ gap: space.sm, paddingBottom: space.md }}>
            <Txt v="small" color="muted">{`${n?.resolved ?? 0} resolved or closed`}</Txt>
            {type ? <Button kind="soft" icon="close" title={`Only: ${words(type)}`} onPress={() => setType('')} /> : null}
            {all.length === LIMIT && <Note tone="neutral">{`The newest ${LIMIT} reports show here.`}</Note>}
          </View>}
        ListEmptyComponent={<Empty icon="shield-checkmark-outline" title="No reports here" />}
        renderItem={({ item: i }) => (
          <Card onPress={() => setOpen(i)} label={`${words(i.type)}, ${STATUS[i.status].text}, ${i.rider.name ?? 'Rider'}`}>
            <Badges><Badge text={words(i.type)} tone="danger" /><Badge text={STATUS[i.status].text} tone={STATUS[i.status].tone} /></Badges>
            <Txt v="heading" translate="no">{i.rider.name ?? i.rider.phone ?? 'Rider'}</Txt>
            <Txt numberOfLines={3} translate="no">{i.description}</Txt>
            <Txt v="small" color="muted">{dayClock(i.createdAt)}</Txt>
          </Card>
        )} />
      <ChoiceSheet open={picking} title="Kind of report" value={type} options={[{ id: '', label: 'All kinds' }, ...TYPES.map((id) => ({ id, label: words(id) }))]} onClose={() => setPicking(false)} onChange={(v) => { setType(v); setPicking(false); }} />
      {open && <Report key={open.id} i={open} canWrite={!!me?.can.includes('riders:write')} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); void load.reload(); }} />}
    </Screen>
  );
}

function Report({ i, canWrite, onClose, onSaved }: { i: Incident; canWrite: boolean; onClose: () => void; onSaved: () => void }) {
  const { c } = useTheme();
  const { toast } = useFeedback();
  const { width } = useWindowDimensions();
  const [status, setStatus] = useState(i.status);
  const [note, setNote] = useState(i.resolution ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = canWrite && (status !== i.status || note !== (i.resolution ?? ''));
  const spot = i.lat !== null && i.lng !== null ? `${i.lat.toFixed(5)},${i.lng.toFixed(5)}` : null;
  const save = async () => {
    setBusy(true);
    setError(null);
    try { await api(`/api/platform/rider-incidents/${i.id}`, { method: 'PATCH', json: { status, resolution: note.trim() || null } }); onSaved(); toast('Saved'); } catch (e) { setError(saidBy(e)); setBusy(false); }
  };
  return (
    <FormSheet open title={words(i.type)} dirty={dirty} error={error} busy={busy} canSave={dirty} onSave={() => void save()} onClose={onClose}>
      <Txt v="strong" translate="no">{i.rider.name ?? 'Rider'}</Txt>
      <CallButton phone={i.rider.phone} />
      <Txt selectable translate="no">{i.description}</Txt>
      <Fact label="Reported">{dayClock(i.createdAt)}</Fact>
      {i.assignmentId ? <Fact label="Delivery" raw>{i.assignmentId}</Fact> : null}
      {spot ? <Button kind="outline" icon="navigate" title="Open the place in the maps app" onPress={() => { Linking.openURL(`geo:${spot}?q=${spot}`).catch(() => {}); }} /> : <Txt v="small" color="muted">The rider did not share the place.</Txt>}
      {i.photoUrl ? <Image source={picture(i.photoUrl)} cachePolicy="memory" contentFit="contain" accessibilityLabel="Photo of the rider's report" style={{ width: width - space.xl * 2, height: 260, borderRadius: radius.md, backgroundColor: c.sunken }} /> : null}
      {canWrite ? (
        <>
          <Segments label="State of the report" value={status} options={IDS.map((id) => ({ id, label: STATUS[id].text }))} onChange={setStatus} />
          <Field label="What was done" value={note} onChangeText={setNote} maxLength={2000} multiline />
        </>
      ) : i.resolution ? <Fact label="What was done" raw>{i.resolution}</Fact> : null}
    </FormSheet>
  );
}
