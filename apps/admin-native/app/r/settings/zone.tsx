import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Button, Card, Empty, Field, IconButton, Screen, Tap, Toggle, Txt, useFeedback } from '@/components/ui';
import { Note } from '@/components/menu/parts';
import { DrawZone, TypeChoice } from '@/components/settings/draw-zone';
import { useEdit, useSave } from '@/components/settings/form';
import { zonesPath } from '@/components/settings/zones';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { typedAmount, typedWhole } from '@/lib/menu-rules';
import { pinCodes, zoneBody, zoneForm, zoneProblem, type ZoneRow } from '@/lib/settings-rules';
import { useBranch } from '@/lib/settings';
import { radius, space, TOUCH, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';
import { Ionicons } from '@expo/vector-icons';

export default function Zone() {
  const { branch: branchId, id } = useLocalSearchParams<{ branch: string; id?: string }>();
  const { c } = useTheme();
  const { ask } = useFeedback();
  const { load: settings, branch } = useBranch(branchId);
  const load = useLoad<{ zones: ZoneRow[] }>(zonesPath(branchId));
  const zones = load.data?.zones ?? [];
  const zone = id ? zones.find((z) => z.id === id) : null;
  const pin = branch?.latitude != null && branch.longitude != null ? { lat: branch.latitude, lng: branch.longitude } : null;
  const ready = load.data && branch && (zone || !id);
  const { v: f, dirty, set } = useEdit(ready ? zoneForm(zone ?? null, pin) : undefined);
  const { busy, save } = useSave(dirty);
  const [codes, setCodes] = useState('');
  const typed = pinCodes(codes);
  const wrong = f ? zoneProblem(f, !id) : null;

  async function go() {
    if (!f || !branch) return;
    const first = f.isActive && !zones.some((z) => z.isActive && z.id !== id);
    if (first && !zone?.isActive && (await ask({ title: 'Use zones at this branch?', body: `This is the first zone that is on at ${branch.name}. From now on its charge counts instead of the simple delivery charge${f.isDefault ? '.' : ', and addresses outside your zones are refused.'}`, yes: 'Save and use zones', no: 'Go back' })) === null) return;
    const path = '/api/admin/delivery-zones';
    await save(() => api(id ? `${path}/${id}` : path, { method: id ? 'PATCH' : 'POST', json: zoneBody(f, branch.id) }), id ? 'Zone saved' : 'Zone added');
  }
  async function remove() {
    if (!zone) return;
    if ((await ask({ title: `Delete the zone ${zone.name}?`, body: 'Its area and its charges are deleted. Orders already placed stay as they are.', yes: 'Delete the zone', no: 'Keep it', danger: true })) === null) return;
    await save(() => api(`/api/admin/delivery-zones/${zone.id}`, { method: 'DELETE' }), 'Zone deleted');
  }

  return (
    <Screen title={id ? 'Change a zone' : 'Add a zone'} back load={settings.data ? load : settings}
      footer={f && <>
        {wrong && dirty && <Txt v="small" color="muted">{wrong}</Txt>}
        <Button title={id ? 'Save the zone' : 'Add the zone'} busy={busy} disabled={!dirty || !!wrong} onPress={() => void go()} />
      </>}>
      {!f || !branch ? <Empty icon="map-outline" title="This zone was not found" body="Someone may have deleted it." /> : (
        <>
          <Card style={{ gap: space.lg }}>
            <Field label="Name of the zone" value={f.name} maxLength={80} onChangeText={(name) => set({ name })} />
            <TypeChoice value={f.type} onChange={(type) => set({ type })} />
          </Card>
          {f.type === 'PINCODE' ? (
            <Card style={{ gap: space.md }}>
              <Field label="PIN codes" hint="One or more, with a space or a comma between them." value={codes} keyboardType="numbers-and-punctuation" error={typed.bad.length && codes.length > 5 ? `Not a PIN code: ${typed.bad.join(', ')}` : null} onChangeText={setCodes} />
              <Button kind="soft" icon="add" title="Add" disabled={!typed.good.length || typed.bad.length > 0} onPress={() => { set({ pincodes: [...new Set([...f.pincodes, ...typed.good])] }); setCodes(''); }} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {f.pincodes.map((p) => (
                  <Tap key={p} accessibilityLabel={`Remove ${p}`} onPress={() => set({ pincodes: f.pincodes.filter((x) => x !== p) })}
                    style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, borderRadius: radius.pill, backgroundColor: c.primarySoft }}>
                    <Txt num style={{ color: c.onPrimarySoft }}>{p}</Txt><Ionicons name="close" size={18} color={c.onPrimarySoft} />
                  </Tap>
                ))}
              </View>
              {!f.pincodes.length && <Txt color="muted">No PIN code added yet.</Txt>}
            </Card>
          ) : <DrawZone key={f.type} f={f} set={set} branch={{ id: branch.id, pin }} others={zones.filter((z) => z.id !== id)} />}

          <Card style={{ gap: space.md }}>
            <Txt v="heading">Delivery charge</Txt>
            <Txt v="small" color="muted">By the amount of the order. The highest line that fits the order counts.</Txt>
            {!f.brackets.length && (id ? <Note tone="danger">Add at least one delivery charge. Without one, every delivery is refused.</Note>
              : <Txt v="small" color="muted">{`Nothing added: the zone starts with the delivery charge of the branch, ${money(branch.baseDeliveryFee)}. You can change it later.`}</Txt>)}
            {f.brackets.map((b, i) => {
              const change = (p: Partial<typeof b>) => set({ brackets: f.brackets.map((x, n) => (n === i ? { ...x, ...p } : x)) });
              return (
                <View key={i} style={{ gap: space.sm, borderTopWidth: 1, borderTopColor: c.border, paddingTop: space.md }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
                    <View style={{ flex: 1 }}><Field label="Orders from (₹)" value={b.from} keyboardType="decimal-pad" maxLength={8} onChangeText={(t) => change({ from: typedAmount(t) })} /></View>
                    <View style={{ flex: 1 }}><Field label="Charge (₹)" value={b.charge} editable={!b.none} keyboardType="decimal-pad" maxLength={8} onChangeText={(t) => change({ charge: typedAmount(t) })} /></View>
                    <IconButton icon="trash-outline" label="Remove this charge" tone="danger" onPress={() => set({ brackets: f.brackets.filter((_, n) => n !== i) })} />
                  </View>
                  <Toggle title="No delivery for these orders" value={b.none} onChange={(none) => change({ none })} />
                </View>
              );
            })}
            <Button kind="outline" icon="add" title="Add a delivery charge" onPress={() => set({ brackets: [...f.brackets, { from: f.brackets.length ? '' : '0', charge: '', none: false }] })} />
          </Card>

          <Card style={{ gap: space.md }}>
            <Txt v="heading">Extra charge for distance</Txt>
            <Txt v="small" color="muted">Added to the delivery charge, by the distance from the branch.</Txt>
            {f.tiers.map((t, i) => {
              const change = (p: Partial<typeof t>) => set({ tiers: f.tiers.map((x, n) => (n === i ? { ...x, ...p } : x)) });
              return (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
                  <View style={{ flex: 1 }}><Field label="Up to (km)" value={t.upto} keyboardType="decimal-pad" maxLength={6} onChangeText={(x) => change({ upto: typedAmount(x) })} /></View>
                  <View style={{ flex: 1 }}><Field label="Extra (₹)" value={t.charge} keyboardType="decimal-pad" maxLength={8} onChangeText={(x) => change({ charge: typedAmount(x) })} /></View>
                  <IconButton icon="trash-outline" label="Remove this distance" tone="danger" onPress={() => set({ tiers: f.tiers.filter((_, n) => n !== i) })} />
                </View>
              );
            })}
            <Button kind="outline" icon="add" title="Add a distance" onPress={() => set({ tiers: [...f.tiers, { upto: '', charge: '' }] })} />
          </Card>

          <Card style={{ gap: space.lg }}>
            <Field label="Smallest order (₹)" hint="Empty: no smallest order." value={f.minOrder} keyboardType="decimal-pad" maxLength={8} onChangeText={(t) => set({ minOrder: typedAmount(t) })} />
            <Field label="Delivery time shown (minutes)" hint="Empty: worked out for each order." value={f.eta} keyboardType="number-pad" maxLength={4} onChangeText={(t) => set({ eta: typedWhole(t) })} />
            <Field label="Order number" hint="Where zones overlap, the one with the lowest number counts." value={f.priority} keyboardType="number-pad" maxLength={6} onChangeText={(t) => set({ priority: typedWhole(t) })} />
          </Card>
          <Card>
            <Toggle title="Use this zone" sub={f.isActive ? 'Customers in this zone can order.' : 'The zone is kept, but does not count.'} value={f.isActive} onChange={(isActive) => set({ isActive })} />
            <Toggle title="Use it for every other address too" value={f.isDefault} onChange={(isDefault) => set({ isDefault })} />
            {f.isDefault && <Note>{'Every address outside your other zones will be accepted at this zone\'s charge, however far away it is.'}</Note>}
          </Card>
          {zone && <Button kind="plain" icon="trash-outline" title="Delete this zone" onPress={() => void remove()} />}
        </>
      )}
    </Screen>
  );
}
