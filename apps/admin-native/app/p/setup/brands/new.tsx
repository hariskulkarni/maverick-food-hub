import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useUnsaved } from '@/components/menu/parts';
import { BrandForm, EMPTY_BRAND } from '@/components/setup/brand-form';
import { Button, Card, Field, Screen, useFeedback } from '@/components/ui';
import { said, send } from '@/lib/setup';
import { brandAddress, emailProblem } from '@/lib/setup-rules';

export default function NewBrand() {
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const [b, setB] = useState(EMPTY_BRAND);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const leaving = useUnsaved(JSON.stringify(b) !== JSON.stringify(EMPTY_BRAND));
  const slug = brandAddress(b.slug || b.name);
  const ok = b.name.trim().length >= 2 && slug.length > 0 && (!b.contactEmail.trim() || !emailProblem(b.contactEmail));
  const save = async () => {
    if ((await ask({ title: `Add the brand ${b.name.trim()}?`, body: `Its page /brand/${slug} opens to customers at once.`, yes: 'Add the brand' })) === null) return;
    setBusy(true);
    try {
      const text = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.trim() || null]));
      const made = await send<{ id: string }>('/api/platform/brands', { json: { ...text, slug } });
      toast('Brand added');
      leaving(() => router.replace(`/p/setup/brands/${made.id}`));
    } catch (e) { toast(said(e), 'danger'); } finally { setBusy(false); }
  };
  return (
    <Screen title="New brand" back footer={<Button icon="checkmark" title="Add the brand" busy={busy || uploading} disabled={!ok} onPress={() => void save()} />}>
      <BrandForm value={b} onChange={(x) => setB((old) => ({ ...old, ...x }))} onBusy={setUploading} />
      <Card><Field label="Web address" hint={slug ? `flavrly.in/brand/${slug}` : undefined} placeholder={brandAddress(b.name)} value={b.slug} autoCapitalize="none" autoCorrect={false} maxLength={64} onChangeText={(v) => setB((old) => ({ ...old, slug: v.toLowerCase().replace(/[^a-z0-9-]/g, '') }))} /></Card>
    </Screen>
  );
}
