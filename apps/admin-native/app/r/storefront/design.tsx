import { useState } from 'react';
import { HeroSection, type Draft } from '@/components/storefront/hero';
import { BlocksSection, IdentitySection, MenuSection, ThemeSection } from '@/components/storefront/sections';
import { STOREFRONT, useStorefront, type StorefrontPage } from '@/components/storefront/use';
import { useSave } from '@/components/settings/form';
import { Button, Chips, Screen, Txt, useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { changedGroups, designProblem, incomplete, SECTIONS, type Config, type Section } from '@/lib/storefront';

export default function Design() {
  const load = useStorefront();
  const { ask } = useFeedback();
  const [section, setSection] = useState<Section>('hero');
  /** `from`: the page this draft began with. */
  const [edit, setEdit] = useState<{ cfg: Config; from: StorefrontPage } | null>(null);
  const [sending, setSending] = useState(0);
  const page = edit?.from ?? load.data;
  const cfg = edit?.cfg ?? load.data?.config;
  const changes = edit ? changedGroups(edit.from.config, edit.cfg) : {};
  const dirty = Object.keys(changes).length > 0;
  const { busy, save } = useSave(dirty);
  const wrong = cfg ? designProblem(cfg) : null;

  const put = (change: (c: Config) => Config) => setEdit((e) => { const from = e?.from ?? load.data!; return { from, cfg: change(e?.cfg ?? from.config) }; });
  const go = async () => {
    if (!edit) return;
    const missing = incomplete(edit.cfg);
    if (missing.length && (await ask({ title: 'Save the rest?', body: `${missing.join(', ')}: no picture or address yet, so it will not be saved.`, yes: 'Save the rest', no: 'Keep editing' })) === null) return;
    const done = await save(async () => {
      // The server replaces the whole design, so the changes go into what is saved now.
      const now = await api<StorefrontPage>(STOREFRONT);
      if (now.restaurantId !== edit.from.restaurantId) throw new ApiError(409, 'You switched to another restaurant. Open this screen again.');
      await api('/api/admin/storefront', { method: 'PATCH', json: { config: { ...now.config, ...changes } } });
      await load.reload();
    }, 'Your page is saved and live now', 'stay');
    if (done) setEdit(null);
  };

  const draft: Draft | null = cfg && page ? {
    cfg, page, sending: sending > 0, onBusy: (b) => setSending((n) => n + (b ? 1 : -1)),
    set: (group, patch) => put((c) => ({ ...c, [group]: { ...c[group], ...patch } })),
    setSlides: (f) => put((c) => ({ ...c, hero: { ...c.hero, slides: f(c.hero.slides) } })),
    setBlocks: (f) => put((c) => ({ ...c, blocks: f(c.blocks) })),
  } : null;
  return (
    <Screen title="Design of your page" sub={page?.name} back load={load}
      top={<Chips items={[...SECTIONS]} value={section} onChange={setSection} />}
      footer={
        <>
          {wrong && dirty ? <Txt v="small" color="danger" accessibilityLiveRegion="polite">{wrong}</Txt> : <Txt v="small" color="muted">All groups are saved together and show at once.</Txt>}
          <Button title="Save the design" busy={busy} disabled={!dirty || !!wrong || sending > 0} onPress={() => void go()} />
        </>
      }>
      {draft && (section === 'hero' ? <HeroSection {...draft} /> : section === 'identity' ? <IdentitySection {...draft} /> : section === 'theme' ? <ThemeSection {...draft} /> : section === 'menu' ? <MenuSection {...draft} />
        : <BlocksSection {...draft} />)}
    </Screen>
  );
}
