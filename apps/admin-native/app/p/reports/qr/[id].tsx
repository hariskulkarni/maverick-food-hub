import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import * as Print from 'expo-print';
import { CopyRow, useSure } from '@/components/money/parts';
import { useExport } from '@/components/reports/export';
import { QR_LIST, QR_TYPE, type Qr, type QrList } from '@/components/reports/qr';
import { Fact, saidBy } from '@/components/riders/parts';
import { Badge, Button, Card, Empty, Row, Screen, Txt, useFeedback } from '@/components/ui';
import { api, type ApiOptions } from '@/lib/api';
import { radius, space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

const bytesIn = (dataUrl: string) => Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (ch) => ch.charCodeAt(0));
const html = (q: Qr) => `<html><body style="margin:0;display:flex;height:95vh;align-items:center;justify-content:center"><img src="${q.qrPng}" style="width:70vmin;image-rendering:pixelated"></body></html>`;

export default function RestaurantQr() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { toast } = useFeedback();
  const sure = useSure();
  const files = useExport();
  const list = useLoad<QrList>(QR_LIST);
  const load = useLoad<{ qrs: Qr[] }>(`/api/platform/restaurants/${id}/qr`);
  const [busy, setBusy] = useState<string | null>(null);
  const r = list.data?.restaurants.find((x) => x.id === id);

  async function run(key: string, path: string, o: ApiOptions, done: string) {
    if (busy) return;
    setBusy(key);
    try { await api(path, o); toast(done); } catch (e) { toast(saidBy(e), 'danger'); } finally { await Promise.all([load.reload(), list.reload()]); setBusy(null); }
  }
  const remove = async (q: Qr) => {
    if ((await sure('Confirm deleting a QR code', { title: `Delete the QR code ${q.code}?`, body: 'Printed copies of it stop working for good. To stop it for a while, disable it.', yes: 'Delete the QR code', danger: true })) === null) return;
    await run(q.id, `/api/platform/qr/${q.id}`, { method: 'DELETE' }, 'QR code deleted.');
  };
  const print = (q: Qr) => void Print.printAsync({ html: html(q) }).catch(() => toast('The phone could not print this. Try again.', 'danger'));

  return (
    <Screen title={r?.name ?? 'QR codes'} sub={r && `/r/${r.slug}`} back load={load}>
      {r?.missing && (
        <Card tone="warning">
          <Txt>This restaurant has no restaurant QR code in use.</Txt>
          <Button icon="add" title="Make the restaurant QR code" busy={busy === 'new'} disabled={!!busy} onPress={() => void run('new', `/api/platform/qr/ensure/${id}`, { method: 'POST' }, 'The restaurant has a QR code.')} />
        </Card>
      )}
      {load.data?.qrs.length === 0 && <Empty icon="qr-code-outline" title="No QR codes for this restaurant yet" />}
      {load.data?.qrs.map((q) => {
        const branch = r?.branches.find((b) => b.id === q.branchId);
        return (
          <Card key={q.id}>
            <View style={{ flexDirection: 'row', gap: space.lg, alignItems: 'center' }}>
              {/* A scanner needs dark on white, in the dark theme too. */}
              <Image source={q.qrPng} accessibilityLabel={`QR code ${q.code}`} style={{ width: 104, height: 104, borderRadius: radius.sm, backgroundColor: '#ffffff' }} />
              <View style={{ flex: 1, gap: space.xs }}>
                <Txt v="heading" translate="no">{q.code}</Txt>
                <Badge text={QR_TYPE[q.type] ?? q.type} />
                <Badge text={q.isActive ? 'In use' : 'Disabled'} tone={q.isActive ? 'success' : 'neutral'} icon={q.isActive ? 'checkmark' : 'pause'} />
              </View>
            </View>
            {branch && <Fact label="Branch" raw>{branch.city ? `${branch.name}, ${branch.city}` : branch.name}</Fact>}
            {q.campaignName && <Fact label="Campaign" raw>{q.campaignName}</Fact>}
            <Fact label="Scans">{String(q.scanCount)}</Fact>
            <CopyRow label="Address in the code" value={q.url} />
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button kind="soft" icon="share-outline" title="Picture" style={{ flex: 1 }} onPress={() => files.give({ name: `flavrly-qr-${q.code}.png`, bytes: bytesIn(q.qrPng) })} />
              <Button kind="soft" icon="print-outline" title="Print" style={{ flex: 1 }} onPress={() => print(q)} />
            </View>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button kind="outline" icon={q.isActive ? 'eye-off-outline' : 'eye-outline'} title={q.isActive ? 'Disable' : 'Use again'} style={{ flex: 1 }} busy={busy === q.id} disabled={!!busy}
                onPress={() => void run(q.id, `/api/platform/qr/${q.id}`, { method: 'PATCH', json: { isActive: !q.isActive } }, q.isActive ? 'QR code disabled.' : 'QR code in use again.')} />
              <Button kind="outline" icon="trash-outline" title="Delete" style={{ flex: 1 }} disabled={!!busy} onPress={() => void remove(q)} />
            </View>
          </Card>
        );
      })}
      {r?.branches.some((b) => !b.hasQr) && (
        <Card>
          <Txt v="heading" accessibilityRole="header">Make a QR code for a branch</Txt>
          {r.branches.filter((b) => !b.hasQr).map((b) => (
            <Row key={b.id} raw icon="add" tone="primary" title={b.name} sub={b.city ?? undefined}
              onPress={busy ? undefined : () => void run(b.id, `/api/platform/restaurants/${id}/qr`, { json: { type: 'BRANCH', branchId: b.id } }, 'The branch has a QR code.')} />
          ))}
        </Card>
      )}
      {files.sheet}
    </Screen>
  );
}
