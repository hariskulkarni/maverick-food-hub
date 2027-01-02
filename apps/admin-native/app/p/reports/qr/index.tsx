import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Fact, saidBy } from '@/components/riders/parts';
import { onQuickScroll, QUICK_SPACE, useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Chips, Empty, Screen, SearchField, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';
import { QR_LIST, type QrList } from '@/components/reports/qr';

export default function QrCodes() {
  const { c } = useTheme();
  const router = useRouter();
  const { toast } = useFeedback();
  const load = useLoad<QrList>(QR_LIST);
  const [text, setText] = useState('');
  const [show, setShow] = useState<'all' | 'missing'>('all');
  const [busy, setBusy] = useState(false);
  const t = load.data?.totals;
  const q = text.trim().toLowerCase();
  const rows = (load.data?.restaurants ?? []).filter((r) => (show === 'all' || r.missing) && (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q)));

  async function makeMissing() {
    if (busy) return;
    setBusy(true);
    try {
      const d = await api<{ created: number; skipped: number }>('/api/platform/qr/ensure-all', { method: 'POST', timeoutMs: 120_000 });
      toast(d.created > 0 ? `New QR codes: ${d.created}. Already there: ${d.skipped}.` : 'All restaurants already have a QR code.');
    } catch (e) { toast(saidBy(e), 'danger'); } finally { await load.reload(); setBusy(false); }
  }
  useQuickActions(t?.missing ? [{ icon: 'add', label: 'Make the missing QR codes', onPress: () => void makeMissing() }] : null);

  return (
    <Screen title="QR codes" back load={load} scroll={false}
      top={<>
        <View style={{ paddingHorizontal: space.lg }}><SearchField value={text} onChangeText={setText} placeholder="Name or web address" /></View>
        <Chips value={show} onChange={setShow} items={[{ id: 'all', label: 'All', count: load.data?.restaurants.length }, { id: 'missing', label: 'Without a restaurant QR', count: t?.missing }]} />
      </>}>
      <FlashList data={rows} keyExtractor={(r) => r.id} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ListHeaderComponent={t && (
          <Card style={{ marginBottom: space.md }}>
            <Fact label="Codes in use">{String(t.active)}</Fact>
            <Fact label="Scans by customers">{String(t.scans)}</Fact>
            {t.missing > 0 && <Button icon="add" title="Make the missing QR codes" busy={busy} onPress={() => void makeMissing()} />}
          </Card>
        )}
        ListEmptyComponent={<Empty icon="qr-code-outline" title={q || show === 'missing' ? 'Nothing found' : 'No active restaurants yet'} />}
        renderItem={({ item: r }) => (
          <Card onPress={() => router.push(`/p/reports/qr/${r.id}`)} label={r.name}>
            <Txt v="heading" translate="no">{r.name}</Txt>
            <Txt v="small" color="muted" translate="no">{`/r/${r.slug}`}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Badge text={`${r.codes} codes`} icon="qr-code-outline" />
              <Badge text={`${r.scans} scans`} icon="scan-outline" />
              {r.missing && <Badge text="No restaurant QR" tone="warning" icon="alert-circle-outline" />}
            </View>
          </Card>
        )} />
    </Screen>
  );
}
