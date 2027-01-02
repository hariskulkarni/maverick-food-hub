import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Button, Card, Empty, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { ChangeList, type Entry } from '@/components/menu/change-list';
import { Ticks, useUnsaved } from '@/components/menu/parts';
import { api } from '@/lib/api';
import { saidBy, useMenu } from '@/lib/menu';
import { plural } from '@/lib/menu-rules';
import { useLoad } from '@/lib/use-load';

interface Target { id: string; name: string; restaurant: string; managed: boolean }

export default function Copy() {
  const router = useRouter();
  const { toast } = useFeedback();
  const { load, menu } = useMenu();
  const places = useLoad<{ targets: Target[] }>(menu?.branchId ? `/api/admin/menu/copy?branchId=${menu.branchId}` : null);
  const categories = menu?.categories ?? [];
  const targets = places.data?.targets ?? [];
  const [picked, setPicked] = useState<string[] | null>(null);
  const [to, setTo] = useState<string[]>([]);
  const [prices, setPrices] = useState(true);
  const [availability, setAvailability] = useState(false);
  const [preview, setPreview] = useState<{ id: string; name: string; entries: Entry[] }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = picked ?? categories.map((c) => c.id);
  const leave = useUnsaved(false, preview && !busy ? () => setPreview(null) : null);
  const outlets = (n: number) => plural(n, 'outlet', 'outlets');

  async function run(look: boolean) {
    setBusy(true);
    try {
      const json = { branchId: menu!.branchId, ...(chosen.length < categories.length ? { categoryIds: chosen } : {}), targets: to, prices, availability, preview: look };
      const r = await api<{ targets: unknown }>('/api/admin/menu/copy', { json, timeoutMs: 120_000 });
      if (look) { setPreview(r.targets as typeof preview); return; }
      toast(`Copied to ${outlets(r.targets as number)}. Undo it in History, on the menu of each outlet.`);
      leave(() => router.back());
    } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(false); }
  }

  if (preview) {
    const changes = preview.reduce((n, t) => n + t.entries.length, 0);
    return (
      <Screen key="preview" title="What changes" back footer={<Button busy={busy} disabled={changes === 0} title={changes === 0 ? 'Nothing to copy' : `Copy to ${outlets(to.length)}`} onPress={() => void run(false)} />}>
        {preview.map((t) => <Card key={t.id}><Txt v="heading" translate="no">{t.name}</Txt><ChangeList entries={t.entries} /></Card>)}
      </Screen>
    );
  }
  return (
    <Screen key="form" title="Copy to other outlets" back load={load.data ? places : load}
      footer={targets.length > 0 ? (
        <>
          {to.length > 20 && <Txt v="small" color="danger">Choose at most 20 outlets at a time.</Txt>}
          <Button title="See what will change" busy={busy} disabled={chosen.length === 0 || to.length === 0 || to.length > 20} onPress={() => void run(true)} />
        </>
      ) : undefined}>
      {targets.length === 0 ? <Empty icon="storefront-outline" title="No other outlet" body="You do not manage any other outlet or branch yet." /> : (
        <>
          <Txt color="muted">Dishes are matched by category and name. Missing ones are added with their sizes and add-ons, and the others are updated. Nothing is removed there.</Txt>
          <Card><Ticks label="Copy to" options={targets.map((t) => ({ id: t.id, name: `${t.restaurant}, ${t.name}`, note: t.managed ? 'Its menu is managed in Novaryq' : undefined }))} value={to} onChange={setTo} /></Card>
          <Card>
            <Toggle title="Use the prices from here" sub={prices ? 'Dishes already there get these prices.' : 'Dishes already there keep their own prices. New dishes still get the price from here.'} value={prices} onChange={setPrices} />
            <Toggle title="Copy what is available" sub={availability ? 'Dishes hidden here are hidden there too.' : 'Dishes already there stay as they are. New dishes are available.'} value={availability} onChange={setAvailability} />
          </Card>
          <Card><Ticks label="What to copy" options={categories} value={chosen} onChange={setPicked} /></Card>
        </>
      )}
    </Screen>
  );
}
