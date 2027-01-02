import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Card, Empty, Row, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { Note } from '@/components/menu/parts';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { saidBy } from '@/lib/menu';
import { dateToTyped } from '@/lib/map-core';
import { weekOf, weekText } from '@/lib/settings-rules';
import { useBranch } from '@/lib/settings';

export default function BranchSettings() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { load, branch: b } = useBranch(id);
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const open = (part: string) => router.push(`/r/settings/branch-${part}?id=${id}` as never);

  async function setActive(on: boolean) {
    if (!b) return;
    if (!on && (await ask({ title: `Stop orders at ${b.name}?`, body: 'Customers cannot order from this branch until someone switches it on again. To stop for a short time, use Branches in the menu: it starts again by itself.', yes: 'Stop orders', no: 'Keep taking orders', danger: true })) === null) return;
    setBusy(true);
    try {
      await api(`/api/admin/settings/branch/${b.id}`, { method: 'PATCH', json: { isActive: on } });
      toast(on ? 'The branch takes orders again' : 'The branch takes no orders now');
      await load.reload();
    } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(false); }
  }

  return (
    <Screen title="Branch" back load={load}>
      {!b ? <Empty icon="business-outline" title="This branch was not found" /> : (
        <>
          <Txt v="title" translate="no">{b.name}</Txt>
          {b.noDelivery && <Note>This branch is not on the map. Delivery orders are refused until you set the pin or draw a delivery zone. Pickup keeps working.</Note>}
          {b.licence.needsAttention && <Note tone={b.licence.state === 'expired' ? 'danger' : 'warning'}>{`Food licence: ${b.licence.label}`}</Note>}
          <Card><Toggle title="Accepting orders" sub={b.isActive ? 'Customers can order in the opening hours.' : 'Customers cannot order from this branch.'} value={b.isActive} disabled={busy} onChange={(v) => void setActive(v)} /></Card>
          <Card>
            <Row icon="location-outline" title="Name, phone, address and map pin" sub={`${b.line1}, ${b.city}`} onPress={() => open('address')} />
            <Row icon="time-outline" title="Opening hours" sub={weekText(weekOf(b.hours))} onPress={() => open('hours')} />
            <Row icon="cash-outline" title="Delivery charge, tax and packing" sub={`${money(b.baseDeliveryFee)}, then ${money(b.perKmDeliveryFee)} per km, up to ${b.serviceRadiusKm} km`} onPress={() => open('fees')} />
            <Row icon="document-text-outline" title="Food licence (FSSAI)" sub={b.fssaiExpiresOn ? `${b.licence.label} (${dateToTyped(b.fssaiExpiresOn)})` : b.licence.label} tone={b.licence.needsAttention ? 'warning' : 'neutral'} onPress={() => open('licence')} />
            <Row icon="map-outline" title="Delivery zones" sub="Exact areas with their own charge" onPress={() => router.push(`/r/settings/zones?branch=${b.id}` as never)} />
          </Card>
        </>
      )}
    </Screen>
  );
}
