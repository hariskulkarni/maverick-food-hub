/** The other groups of the page design: who you are, colours, extra parts and the menu layout. */
import { View } from 'react-native';
import { Image } from 'expo-image';
import { Pick, Segments } from '@/components/menu/parts';
import { Button, Field, IconButton, Toggle, Txt } from '@/components/ui';
import { picture } from '@/lib/menu';
import { BLOCKS, COLOUR, MAX_BLOCKS, MAX_GALLERY, newBlock, type Block, type BlockType, type Config, type Social } from '@/lib/storefront';
import { radius, space, useTheme } from '@/lib/theme';
import type { Draft } from './hero';
import { Colour, LinkField, Media, NumberField, Ordered, Part, type Change } from './parts';

const TALL = { minHeight: 110, textAlignVertical: 'top' } as const;
const SOCIAL: [Social, string, string][] = [
  ['instagram', 'Instagram', 'https://instagram.com/...'], ['facebook', 'Facebook', 'https://facebook.com/...'], ['twitter', 'X (Twitter)', 'https://x.com/...'],
  ['youtube', 'YouTube', 'https://youtube.com/@...'], ['whatsapp', 'WhatsApp', '+91...'], ['website', 'Website', 'https://...'],
];

export function IdentitySection({ cfg, page, set, onBusy }: Draft) {
  const { c } = useTheme();
  const { branding: b, about, seo, footer } = cfg;
  const logo = b.logoDisplay;
  const setLogo = (p: Partial<typeof logo>) => set('branding', { logoDisplay: { ...logo, ...p } });
  return (
    <>
      <Part title="Name line and colour">
        <Field label="Short line under the name" hint="Empty: the line from your restaurant details is used." value={b.tagline} maxLength={160} onChangeText={(tagline) => set('branding', { tagline })} />
        <Colour label="Main colour of your page" value={b.accentColor} onChange={(accentColor) => set('branding', { accentColor })} />
      </Part>
      <Part title="Logo" sub="How your logo sits on the banner.">
        {page.logoUrl ? (
          <View style={{ alignItems: 'center', padding: space.lg, borderRadius: radius.md, backgroundColor: c.sunken }}>
            <View style={{ width: 96, height: 96, overflow: 'hidden', padding: logo.padding >= 0 && logo.padding <= 24 ? logo.padding : 0, backgroundColor: COLOUR.test(logo.background) ? logo.background : undefined, borderRadius: logo.shape === 'circle' ? 48 : logo.shape === 'rounded' ? 16 : 0 }}>
              <Image source={picture(page.logoUrl)} accessibilityLabel="Your logo in this style" contentFit={logo.fit as 'contain'} style={{ flex: 1 }} />
            </View>
          </View>
        ) : <Txt color="muted">There is no logo yet. Add one under Name, logo and contact.</Txt>}
        <Pick label="How the logo fills its place" value={logo.fit} options={page.choices.logoFit} onChange={(fit) => setLogo({ fit })} />
        <Pick label="Shape" value={logo.shape} options={page.choices.logoShape} onChange={(shape) => setLogo({ shape })} />
        <NumberField label="Space round the logo (0 to 24)" value={logo.padding} min={0} max={24} onChange={(padding) => setLogo({ padding })} />
        <Colour label="Colour behind the logo" value={logo.background} onChange={(background) => setLogo({ background })} />
      </Part>
      <Part title="Your story" sub="Shown above the menu.">
        <Toggle title="Show the story" value={about.enabled} onChange={(enabled) => set('about', { enabled })} />
        {about.enabled && (
          <>
            <Field label="Title" value={about.title} maxLength={120} onChangeText={(title) => set('about', { title })} />
            <Field label="Text" value={about.body} maxLength={4000} multiline style={TALL} onChangeText={(body) => set('about', { body })} />
            <Media label="Picture (optional)" value={about.imageSrc} onChange={(imageSrc) => set('about', { imageSrc })} onBusy={onBusy} />
          </>
        )}
      </Part>
      <Part title="Your other pages" sub="Shown as small pictures at the bottom of your page.">
        {SOCIAL.map(([id, label, hint]) => <Field key={id} label={label} placeholder={hint} value={cfg.social[id] ?? ''} maxLength={2048} autoCapitalize="none" autoCorrect={false} onChangeText={(v) => set('social', { [id]: v })} />)}
      </Part>
      <Part title="Google and sharing" sub="How your page looks in Google and when somebody shares it.">
        <Field label="Title" hint="Empty: the name of your restaurant." value={seo.metaTitle} maxLength={120} onChangeText={(metaTitle) => set('seo', { metaTitle })} />
        <Field label="Short text" hint="About 150 letters." value={seo.metaDescription} maxLength={320} multiline onChangeText={(metaDescription) => set('seo', { metaDescription })} />
        <Media label="Picture when shared" value={seo.ogImage} onChange={(ogImage) => set('seo', { ogImage })} onBusy={onBusy} />
        <Txt v="small" color="muted">Empty: your large photo.</Txt>
      </Part>
      <Part title="Text at the bottom">
        <Field label="Text" value={footer.text} maxLength={600} multiline onChangeText={(text) => set('footer', { text })} />
      </Part>
    </>
  );
}

export function ThemeSection({ cfg: { theme }, set }: Draft) {
  return (
    <Part title="Colours and letters">
      <Colour label="Second colour" value={theme.secondaryColor} onChange={(secondaryColor) => set('theme', { secondaryColor })} />
      <Pick label="Letters" value={theme.fontPair} onChange={(fontPair) => set('theme', { fontPair })} options={[
        { id: 'modern', label: 'Modern', sub: 'Jakarta and Inter' }, { id: 'classic', label: 'Classic', sub: 'Playfair and Source' }, { id: 'playful', label: 'Playful', sub: 'Poppins and Nunito' }, { id: 'editorial', label: 'Magazine', sub: 'Fraunces' },
      ]} />
      <Segments label="Buttons" value={theme.buttonRadius} options={[{ id: 'sharp', label: 'Square corners' }, { id: 'rounded', label: 'Soft corners' }, { id: 'pill', label: 'Round' }]} onChange={(buttonRadius) => set('theme', { buttonRadius })} />
    </Part>
  );
}

function BlockForm({ b, change, onBusy, sending }: { b: Block; change: Change<Block>; onBusy: (x: boolean) => void; sending: boolean }) {
  const images = b.images ?? [];
  return (
    <>
      <Segments label="Place" value={b.position} options={[{ id: 'top', label: 'Above the menu' }, { id: 'bottom', label: 'Below the menu' }]} onChange={(position) => change({ position })} />
      <Segments label="Side" value={b.align} options={[{ id: 'left', label: 'Left' }, { id: 'center', label: 'Middle' }, { id: 'right', label: 'Right' }]} onChange={(align) => change({ align })} />
      {b.type !== 'spacer' && <Field label="Title (optional)" value={b.title ?? ''} maxLength={160} onChangeText={(title) => change({ title })} />}
      {b.type === 'richtext' && <Field label="Text" value={b.body ?? ''} maxLength={4000} multiline style={TALL} onChangeText={(body) => change({ body })} />}
      {b.type === 'image' && (
        <>
          <Media label="Picture" value={b.src} onChange={(src) => change({ src })} onBusy={onBusy} />
          <Field label="What the picture shows (optional)" hint="Read aloud to people who cannot see it." value={b.alt ?? ''} maxLength={200} onChangeText={(alt) => change({ alt })} />
        </>
      )}
      {b.type === 'cta' && (
        <>
          <Field label="Text (optional)" value={b.body ?? ''} maxLength={600} multiline onChangeText={(body) => change({ body })} />
          <Field label="Words on the button" value={b.ctaLabel ?? ''} maxLength={60} onChangeText={(ctaLabel) => change({ ctaLabel })} />
          <LinkField label="What the button opens" hint="A web address, or a page of the site such as /reserve" value={b.ctaHref} onChange={(ctaHref) => change({ ctaHref })} />
        </>
      )}
      {b.type === 'gallery' && (
        <>
          {images.map((src, i) => (
            <View key={i} style={{ gap: space.sm }}>
              <Media label={`Picture ${i + 1}`} value={src} onChange={(v) => change((now) => ({ images: (now.images ?? []).map((x, n) => (n === i ? v : x)) }))} onBusy={onBusy} />
              {!sending && <View style={{ alignSelf: 'flex-end' }}><IconButton icon="trash-outline" tone="danger" label={`Remove Picture ${i + 1}`} onPress={() => change({ images: images.filter((_, n) => n !== i) })} /></View>}
            </View>
          ))}
          {images.length < MAX_GALLERY && <Button kind="soft" icon="add" title="Add a picture" onPress={() => change({ images: [...images, ''] })} />}
        </>
      )}
      {b.type === 'embed' && <LinkField label="Address of the video or map" hint="The address for embedding, for example https://www.youtube.com/embed/... Only https addresses work." value={b.embedUrl} onChange={(embedUrl) => change({ embedUrl })} />}
      {b.type === 'spacer' && <NumberField label="Height (8 to 240)" value={b.height ?? 48} min={8} max={240} onChange={(height) => change({ height })} />}
    </>
  );
}

export function BlocksSection({ cfg, setBlocks, onBusy, sending }: Draft) {
  const { blocks } = cfg;
  return (
    <Part title="Extra parts" sub="Text, pictures, a button, a video or a map, above or below the menu.">
      <Ordered items={blocks} name={(i) => `Part ${i + 1}`} about={(b) => `${BLOCKS[b.type]}${b.title ? `: ${b.title}` : ''}`} onChange={setBlocks} locked={sending}>
        {(b, change) => <BlockForm b={b} change={change} onBusy={onBusy} sending={sending} />}
      </Ordered>
      {blocks.length === 0 && <Txt color="muted">There are no extra parts yet.</Txt>}
      {blocks.length < MAX_BLOCKS
        ? <Pick<BlockType> label="Add a part" disabled={sending} placeholder="Choose what to add" value={null} options={(Object.keys(BLOCKS) as BlockType[]).map((id) => ({ id, label: BLOCKS[id] }))} onChange={(type) => setBlocks((l) => [...l, newBlock(type)])} />
        : <Txt v="small" color="muted">{`${MAX_BLOCKS} parts is the most.`}</Txt>}
    </Part>
  );
}

type Rail = Config['topSellers'] | Config['combos'];
function RailForm({ v, onChange }: { v: Rail; onChange: (p: Partial<Pick<Rail, 'enabled' | 'eyebrow' | 'heading' | 'subheading' | 'limit'>>) => void }) {
  return (
    <>
      <Field label="Small words above the title" hint="Empty: nothing shows." value={v.eyebrow} maxLength={60} onChangeText={(eyebrow) => onChange({ eyebrow })} />
      <Field label="Title" value={v.heading} maxLength={120} onChangeText={(heading) => onChange({ heading })} />
      <Field label="Line under the title (optional)" value={v.subheading} maxLength={240} onChangeText={(subheading) => onChange({ subheading })} />
      <NumberField label="How many to show (1 to 12)" value={v.limit} min={1} max={12} onChange={(limit) => onChange({ limit })} />
    </>
  );
}

export function MenuSection({ cfg: { layout, topSellers: t, combos: k }, set }: Draft) {
  return (
    <>
      <Part title="Menu">
        <Segments label="Dishes as" value={layout.menuLayout} options={[{ id: 'list', label: 'A list' }, { id: 'grid', label: 'Tiles' }]} onChange={(menuLayout) => set('layout', { menuLayout })} />
        <View>
          <Toggle title="Search" value={layout.showSearch} onChange={(showSearch) => set('layout', { showSearch })} />
          <Toggle title="Filters such as veg" value={layout.showFilters} onChange={(showFilters) => set('layout', { showFilters })} />
          <Toggle title="Offers" value={layout.showOffersStrip} onChange={(showOffersStrip) => set('layout', { showOffersStrip })} />
        </View>
      </Part>
      <Part title="Most ordered dishes" sub="A row above the menu.">
        <Toggle title="Show this row" value={t.enabled} onChange={(enabled) => set('topSellers', { enabled })} />
        {t.enabled && (
          <>
            <RailForm v={t} onChange={(p) => set('topSellers', p)} />
            <View>
              <Toggle title="Mark with the place, such as #1 BESTSELLER" value={t.showRankBadge} onChange={(showRankBadge) => set('topSellers', { showRankBadge })} />
              <Toggle title="How often it was ordered in 30 days" value={t.showSoldCount} onChange={(showSoldCount) => set('topSellers', { showSoldCount })} />
            </View>
          </>
        )}
      </Part>
      <Part title="Combos" sub="A row of your combos.">
        <Toggle title="Show this row" value={k.enabled} onChange={(enabled) => set('combos', { enabled })} />
        {k.enabled && (
          <>
            <RailForm v={k} onChange={(p) => set('combos', p)} />
            <Toggle title="Orange Combo mark on each card" value={k.showComboBadge} onChange={(showComboBadge) => set('combos', { showComboBadge })} />
          </>
        )}
      </Part>
    </>
  );
}
