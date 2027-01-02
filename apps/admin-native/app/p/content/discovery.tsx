import { useState } from 'react';
import { Linking } from 'react-native';
import { ColumnForm, NumberField, SlideForm, SlideView, TileForm } from '@/components/content/discovery-parts';
import { MediaField } from '@/components/content/media-field';
import { Note, Pick, Segments, useUnsaved } from '@/components/menu/parts';
import { Head, useSteps } from '@/components/people/parts';
import { DragList } from '@/components/setup/drag-list';
import { Badge, Button, Card, Chips, Field, IconButton, Screen, Toggle, Txt } from '@/components/ui';
import { api, API_BASE, ApiError } from '@/lib/api';
import {
  changedSections, configProblem, HEIGHTS, MAX, NEW_SLIDE, NEW_TILE, renames, SECTIONS, slideProblem, SOCIAL, tileProblem, tileSlug, TRANSITIONS, WIDTHS, type Column, type Config, type Section, type Slide, type Tile,
} from '@/lib/content-discovery';
import { moved } from '@/lib/menu-rules';
import { useSession } from '@/lib/session';
import { send } from '@/lib/setup';
import { useLoad } from '@/lib/use-load';

type Life = 'active' | 'scheduled' | 'paused' | 'expired';
interface Offer { id: string; name: string; code: string | null; lifecycle: Life; scope: string | null }
interface Answer { config: Config; offers: Offer[]; restaurants: { id: string; name: string; cuisine: string | null }[] }
const URL_ = '/api/app/admin/content/discovery';
const LIFE: Record<Life, { label: string; tone: 'success' | 'warning' | 'neutral' | 'danger' }> = { active: { label: 'Runs now', tone: 'success' }, scheduled: { label: 'Starts later', tone: 'warning' }, paused: { label: 'Paused', tone: 'neutral' }, expired: { label: 'Ended', tone: 'danger' } };
/** Banners, tiles and columns have no id. A key belongs to the object, so it moves with it. */
const keys = new WeakMap<object, string>();
let made = 0;
const keyOf = (x: object) => { let k = keys.get(x); if (!k) { k = `k${++made}`; keys.set(x, k); } return k; };

export default function Discovery() {
  const { me } = useSession();
  const read = !!me?.can.includes('cms:read');
  const load = useLoad<Answer>(read ? URL_ : null);
  if (!read) return <Screen title="Restaurants page" back><Note>You do not have access to this.</Note></Screen>;
  return load.data ? <Editor first={load.data} write={!!me?.can.includes('cms:write')} /> : <Screen title="Restaurants page" back load={load} />;
}

type At = { on: 'form' } | { on: 'review' } | { on: 'slide' | 'tile' | 'column'; i: number };
function Editor({ first, write }: { first: Answer; write: boolean }) {
  const steps = useSteps();
  const [saved, setSaved] = useState(first.config);
  const [cfg, setCfg] = useState(first.config);
  const [tab, setTab] = useState<Section>('carousel');
  const [view, setView] = useState<At>({ on: 'form' });
  const [uploading, setUploading] = useState(false);
  const form = () => setView({ on: 'form' });
  const changed = changedSections(saved, cfg);
  useUnsaved(changed.length > 0, view.on === 'form' ? null : form);
  const patch = <K extends Section>(k: K, v: Partial<Config[K]>) => setCfg((x) => ({ ...x, [k]: { ...x[k], ...v } }));
  const put = <T,>(list: T[], i: number, v: Partial<T>) => list.map((x, n) => (n === i ? { ...x, ...v } : x));
  const wrong = configProblem(cfg);
  const moves = renames(saved, cfg);

  const publish = async () => {
    if ((await steps.ask({ title: 'Put this on the website now?', body: 'Every customer sees the new page at once.', yes: 'Publish' })) === null) return;
    await steps.run('publish', async () => {
      const now = (await api<Answer>(URL_)).config;
      if (JSON.stringify(now) !== JSON.stringify(saved) && (await steps.ask({ title: 'Somebody else changed this page', body: 'It was changed after you opened it. Publishing yours removes what they changed.', yes: 'Publish mine', danger: true })) === null) throw new ApiError(409, 'Nothing was published.');
      const { config } = await send<{ config: Config }>('/api/platform/discovery-cms', { method: 'PATCH', json: { config: cfg } });
      setSaved(config); setCfg(config); form();
      steps.toast('Published');
    });
  };

  const { carousel: ca, topOffers: to, whatsOnYourMind: wo, restaurantsNearby: ne, footer: fo, seo } = cfg;
  if (view.on === 'slide' && ca.slides[view.i]) return <SlideForm s={ca.slides[view.i]!} at={view.i} uploading={uploading} onBusy={setUploading} onClose={form} edit={(x) => setCfg((o) => ({ ...o, carousel: { ...o.carousel, slides: put<Slide>(o.carousel.slides, view.i, x) } }))} onDelete={() => { form(); patch('carousel', { slides: ca.slides.filter((_, n) => n !== view.i) }); }} />;
  if (view.on === 'tile' && wo.tiles[view.i]) return <TileForm t={wo.tiles[view.i]!} at={view.i} uploading={uploading} onBusy={setUploading} onClose={form} edit={(x) => setCfg((o) => ({ ...o, whatsOnYourMind: { ...o.whatsOnYourMind, tiles: put<Tile>(o.whatsOnYourMind.tiles, view.i, x) } }))} onDelete={() => { form(); patch('whatsOnYourMind', { tiles: wo.tiles.filter((_, n) => n !== view.i) }); }} />;
  if (view.on === 'column' && fo.columns[view.i]) return <ColumnForm x={fo.columns[view.i]!} at={view.i} onClose={form} edit={(x) => patch('footer', { columns: put<Column>(fo.columns, view.i, x) })} onDelete={() => { form(); patch('footer', { columns: fo.columns.filter((_, n) => n !== view.i) }); }} />;
  if (view.on === 'review') return (
    <Screen title="Check before you publish" footer={<><Button icon="earth" title="Publish for customers" busy={!!steps.busy} disabled={!changed.length || !!wrong} onPress={() => void publish()} /><Button kind="outline" title="Back to the form" onPress={form} /></>}>
      <Card><Head>What changes</Head>{changed.map((s) => <Txt key={s.id}>{s.label}</Txt>)}</Card>
      {moves.length > 0 && <Card tone="warning"><Txt v="strong">Some tiles get a new web address</Txt><Txt>The old pages close, and visitors go to the new ones.</Txt>{moves.map((m) => <Txt key={m.from} v="small" translate="no">{`/category/${m.from} → /category/${m.to}`}</Txt>)}</Card>}
      {changed.some((s) => s.id === 'carousel') && ca.enabled && ca.slides.filter((s) => s.enabled).map((s) => <SlideView key={keyOf(s)} s={s} />)}
    </Screen>
  );

  const offers = new Map(first.offers.map((o) => [o.id, o]));
  const places = new Map(first.restaurants.map((r) => [r.id, r]));
  return (
    <Screen title="Restaurants page" sub="What customers see on /restaurants" back top={<Chips value={tab} onChange={(v) => setTab(v as Section)} items={SECTIONS} />}
      footer={write && changed.length > 0 ? <>{wrong ? <Txt v="small" color="danger">{wrong}</Txt> : null}<Button icon="arrow-forward" title="Check and publish" busy={uploading} disabled={!!wrong} onPress={() => setView({ on: 'review' })} /></> : undefined}>
      {!write && <Note tone="info">You can look at this page, but not change it.</Note>}
      {tab === 'carousel' && (
        <>
          <Card>
            <Toggle title="Show the banners" value={ca.enabled} disabled={!write} onChange={(enabled) => patch('carousel', { enabled })} />
            {ca.slides.length === 0 ? <Txt color="muted">No banners yet.</Txt> : <DragList disabled={!write} items={ca.slides.map((s, i) => ({ id: keyOf(s), title: s.headline || s.alt || `${i + 1}`, sub: slideProblem(s) ?? (s.enabled ? 'Customers see it' : 'Hidden') }))} onMove={(a, b) => patch('carousel', { slides: moved(ca.slides, a, b) })} onOpen={write ? (_, i) => setView({ on: 'slide', i }) : undefined} />}
            {write && ca.slides.length < MAX.slides && <Button kind="soft" icon="add" title="Add a banner" onPress={() => { patch('carousel', { slides: [...ca.slides, { ...NEW_SLIDE }] }); setView({ on: 'slide', i: ca.slides.length }); }} />}
          </Card>
          {write && (
            <Card>
              <Head>How the banners move</Head>
              <NumberField key={`a${saved.carousel.autoplayMs}`} label="Next banner after, in milliseconds" hint="5000 is 5 seconds. 0 means they do not move by themselves." value={ca.autoplayMs} min={0} max={30_000} onChange={(autoplayMs) => patch('carousel', { autoplayMs })} />
              <Segments label="Movement" value={ca.transition} options={TRANSITIONS} onChange={(transition) => patch('carousel', { transition })} />
              <NumberField key={`t${saved.carousel.transitionMs}`} label="Length of the movement, in milliseconds" value={ca.transitionMs} min={200} max={2000} onChange={(transitionMs) => patch('carousel', { transitionMs })} />
              <NumberField key={`o${saved.carousel.arrowOpacity}`} label="Strength of the arrows, in %" value={ca.arrowOpacity} min={0} max={80} onChange={(arrowOpacity) => patch('carousel', { arrowOpacity })} />
              <Pick label="Width" value={ca.width} options={WIDTHS} onChange={(width) => patch('carousel', { width })} />
              <Pick label="Height" value={ca.height} options={HEIGHTS} onChange={(height) => patch('carousel', { height })} />
            </Card>
          )}
        </>
      )}
      {tab === 'topOffers' && (
        <>
          <Card>
            <Toggle title="Show the top offers" value={to.enabled} disabled={!write} onChange={(enabled) => patch('topOffers', { enabled })} />
            <Field label="Title" value={to.heading} maxLength={80} editable={write} onChangeText={(heading) => patch('topOffers', { heading })} />
            <Field label="Line below" value={to.subheading} maxLength={200} editable={write} onChangeText={(subheading) => patch('topOffers', { subheading })} />
          </Card>
          <Card>
            <Head>Always first</Head>
            <Txt v="small" color="muted">Offers you choose here come first. The others follow by themselves. An offer shows only while it runs.</Txt>
            <Chosen write={write} ids={to.pinnedOfferIds} name={(id) => offers.get(id)?.name ?? 'This offer was deleted'} sub={(id) => { const o = offers.get(id); return o && LIFE[o.lifecycle].label; }} onChange={(pinnedOfferIds) => patch('topOffers', { pinnedOfferIds })} />
            {write && to.pinnedOfferIds.length < MAX.ids && first.offers.length > 0 && <Pick label="Add an offer" value={null} placeholder="Choose" options={first.offers.filter((o) => !to.pinnedOfferIds.includes(o.id)).map((o) => ({ id: o.id, raw: true, label: [o.name, o.code].filter(Boolean).join(' · '), sub: LIFE[o.lifecycle].label }))} onChange={(id) => patch('topOffers', { pinnedOfferIds: [...to.pinnedOfferIds, id] })} />}
            {first.offers.length === 0 && <Txt color="muted">No restaurant has an offer yet.</Txt>}
          </Card>
          {write && (
            <Card>
              <NumberField key={`l${saved.topOffers.limit}`} label="Offers shown at most" value={to.limit} min={1} max={30} onChange={(limit) => patch('topOffers', { limit })} />
              <Toggle title="Move by themselves" value={to.autoplay} onChange={(autoplay) => patch('topOffers', { autoplay })} />
              <NumberField key={`m${saved.topOffers.autoplayMs}`} label="Next offer after, in milliseconds" hint="5000 is 5 seconds." value={to.autoplayMs} min={2000} max={30_000} onChange={(autoplayMs) => patch('topOffers', { autoplayMs })} />
              <Toggle title="Start again at the end" value={to.loop} onChange={(loop) => patch('topOffers', { loop })} />
              <Toggle title="Arrows on computers" value={to.showArrows} onChange={(showArrows) => patch('topOffers', { showArrows })} />
              <Toggle title="Dots below" value={to.showDots} onChange={(showDots) => patch('topOffers', { showDots })} />
              <Toggle title="Stop while the mouse is on it" value={to.pauseOnHover} onChange={(pauseOnHover) => patch('topOffers', { pauseOnHover })} />
            </Card>
          )}
        </>
      )}
      {tab === 'whatsOnYourMind' && (
        <Card>
          <Toggle title="Show the food tiles" value={wo.enabled} disabled={!write} onChange={(enabled) => patch('whatsOnYourMind', { enabled })} />
          <Field label="Title" value={wo.heading} maxLength={80} editable={write} onChangeText={(heading) => patch('whatsOnYourMind', { heading })} />
          {wo.tiles.length > 0 && <DragList disabled={!write} items={wo.tiles.map((t, i) => ({ id: keyOf(t), title: t.label || `${i + 1}`, sub: tileProblem(t) ?? (t.enabled ? `/category/${tileSlug(t)}` : 'Hidden') }))} onMove={(a, b) => patch('whatsOnYourMind', { tiles: moved(wo.tiles, a, b) })} onOpen={write ? (_, i) => setView({ on: 'tile', i }) : undefined} />}
          {write && wo.tiles.length < MAX.tiles && <Button kind="soft" icon="add" title="Add a tile" onPress={() => { patch('whatsOnYourMind', { tiles: [...wo.tiles, { ...NEW_TILE }] }); setView({ on: 'tile', i: wo.tiles.length }); }} />}
        </Card>
      )}
      {tab === 'restaurantsNearby' && (
        <>
          <Card>
            <Toggle title="Show the title of the list" value={ne.enabled} disabled={!write} onChange={(enabled) => patch('restaurantsNearby', { enabled })} />
            <Field label="Small line above" value={ne.eyebrow} maxLength={80} editable={write} onChangeText={(eyebrow) => patch('restaurantsNearby', { eyebrow })} />
            <Field label="Title" value={ne.heading} maxLength={120} editable={write} onChangeText={(heading) => patch('restaurantsNearby', { heading })} />
            <Field label="Line below" hint="Empty means the line that says how the list is sorted." value={ne.subheading} maxLength={240} editable={write} onChangeText={(subheading) => patch('restaurantsNearby', { subheading })} />
            {write && <Segments label="Order of the list" value={ne.defaultSort} options={[{ id: 'newest', label: 'Newest first' }, { id: 'name', label: 'By name' }]} onChange={(defaultSort) => patch('restaurantsNearby', { defaultSort })} />}
          </Card>
          <Card>
            <Head>Always first</Head>
            <Chosen write={write} ids={ne.featuredRestaurantIds} name={(id) => places.get(id)?.name ?? 'Not open now'} sub={(id) => places.get(id)?.cuisine ?? undefined} onChange={(featuredRestaurantIds) => patch('restaurantsNearby', { featuredRestaurantIds })} />
            {ne.featuredRestaurantIds.length === 0 && <Txt color="muted">None chosen.</Txt>}
            {write && ne.featuredRestaurantIds.length < MAX.ids && <Pick label="Add a restaurant" value={null} placeholder="Choose" options={first.restaurants.filter((r) => !ne.featuredRestaurantIds.includes(r.id)).map((r) => ({ id: r.id, raw: true, label: r.name, sub: r.cuisine ?? undefined }))} onChange={(id) => patch('restaurantsNearby', { featuredRestaurantIds: [...ne.featuredRestaurantIds, id] })} />}
          </Card>
        </>
      )}
      {tab === 'footer' && (
        <>
          <Card>
            <Toggle title="Show the foot of the page" sub="Only on computers." value={fo.enabled} disabled={!write} onChange={(enabled) => patch('footer', { enabled })} />
            <Field label="Short line" value={fo.tagline} maxLength={160} editable={write} onChangeText={(tagline) => patch('footer', { tagline })} />
            <Field label="Text" value={fo.blurb} maxLength={600} multiline editable={write} onChangeText={(blurb) => patch('footer', { blurb })} />
          </Card>
          <Card>
            <Head>Columns with links</Head>
            {fo.columns.length > 0 && <DragList disabled={!write} items={fo.columns.map((x, i) => ({ id: keyOf(x), title: x.title || `${i + 1}`, sub: `${x.links.length} links` }))} onMove={(a, b) => patch('footer', { columns: moved(fo.columns, a, b) })} onOpen={write ? (_, i) => setView({ on: 'column', i }) : undefined} />}
            {write && fo.columns.length < MAX.columns && <Button kind="soft" icon="add" title="Add a column" onPress={() => { patch('footer', { columns: [...fo.columns, { title: '', links: [] }] }); setView({ on: 'column', i: fo.columns.length }); }} />}
          </Card>
          <Card>
            <Head>Social pages</Head>
            {SOCIAL.map((k) => <Field key={k} label={k[0]!.toUpperCase() + k.slice(1)} placeholder="https://…" value={fo.social[k] ?? ''} editable={write} keyboardType="url" autoCapitalize="none" autoCorrect={false} onChangeText={(v) => patch('footer', { social: { ...fo.social, [k]: v } })} />)}
          </Card>
          <Card>
            <Field label="Legal line, left" hint="Empty means © and the name of the brand." value={fo.legalLeft} maxLength={200} editable={write} onChangeText={(legalLeft) => patch('footer', { legalLeft })} />
            <Field label="Legal line, right" value={fo.legalRight} maxLength={200} editable={write} onChangeText={(legalRight) => patch('footer', { legalRight })} />
          </Card>
        </>
      )}
      {tab === 'seo' && (
        <Card>
          <Field label="Title in search results" value={seo.metaTitle} maxLength={120} editable={write} onChangeText={(metaTitle) => patch('seo', { metaTitle })} />
          <Field label="Text in search results" value={seo.metaDescription} maxLength={320} multiline editable={write} onChangeText={(metaDescription) => patch('seo', { metaDescription })} />
          <Field label="Search words" hint="With commas between them." value={seo.keywords} maxLength={320} editable={write} onChangeText={(keywords) => patch('seo', { keywords })} />
          <MediaField label="Picture when the page is shared" folder="seo" disabled={!write} value={seo.ogImage} onChange={(ogImage) => patch('seo', { ogImage })} onBusy={setUploading} />
        </Card>
      )}
      {changed.length > 0 && <Badge text="Not published yet" tone="warning" />}
      <Button kind="outline" icon="open-outline" title="See the page as a customer" onPress={() => void Linking.openURL(`${API_BASE}/restaurants`).catch(() => steps.toast('The phone could not open it.', 'danger'))} />
    </Screen>
  );
}

/** The chosen offers or restaurants, in their order. */
function Chosen({ ids, write, name, sub, onChange }: { ids: string[]; write: boolean; name: (id: string) => string; sub?: (id: string) => string | undefined; onChange: (ids: string[]) => void }) {
  return <DragList disabled={!write} onMove={(a, b) => onChange(moved(ids, a, b))} items={ids.map((id) => ({ id, title: name(id), sub: sub?.(id), right: write ? <IconButton icon="close" label={`Remove ${name(id)}`} onPress={() => onChange(ids.filter((x) => x !== id))} /> : undefined }))} />;
}
