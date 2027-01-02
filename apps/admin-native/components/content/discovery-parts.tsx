/** One banner, one tile and one footer column of the page /restaurants, each on its own screen. */
import { useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { Pick, Segments } from '@/components/menu/parts';
import { Head } from '@/components/people/parts';
import { Button, Card, Field, Screen, Toggle, Txt } from '@/components/ui';
import { BUTTONS, columnProblem, FITS, MAX, PLACES, slideProblem, tileProblem, tileSlug, type Column, type Slide, type Tile } from '@/lib/content-discovery';
import { picture } from '@/lib/menu';
import { typedWhole } from '@/lib/menu-rules';
import { radius, space, useTheme } from '@/lib/theme';
import { MediaField } from './media-field';

/** A number within its limits. A number outside them is not taken over, and the field says so. */
export function NumberField({ label, hint, value, min, max, onChange }: { label: string; hint?: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  const ok = text !== '' && Number(text) >= min && Number(text) <= max;
  return <Field label={label} hint={hint} value={text} keyboardType="number-pad" maxLength={6} error={ok ? null : `Use ${min} to ${max}. Until then ${value} stays.`} onChangeText={(v) => { const t = typedWhole(v); setText(t); if (t !== '' && Number(t) >= min && Number(t) <= max) onChange(Number(t)); }} />;
}

interface EditProps<T> { at: number; edit: (x: Partial<T>) => void; onBusy: (b: boolean) => void; uploading: boolean; onDelete: () => void; onClose: () => void }
const Foot = ({ wrong, uploading, onClose }: { wrong: string | null; uploading: boolean; onClose: () => void }) => <>{wrong ? <Txt v="small" color="muted">{wrong}</Txt> : null}<Button icon="checkmark" title="Done" busy={uploading} onPress={onClose} /></>;

/** Roughly as customers see it. The website decides the exact size for each screen. */
export function SlideView({ s }: { s: Slide }) {
  const { c } = useTheme();
  const src = picture(s.mediaType === 'video' ? s.poster : s.src);
  const [v, h] = s.overlayPosition === 'center' ? ['center', 'center'] : s.overlayPosition.split('-');
  const words = s.eyebrow || s.headline || s.subtext || s.ctaLabel;
  const side = h === 'left' ? 'flex-start' : h === 'right' ? 'flex-end' : 'center';
  return (
    <View accessible accessibilityLabel={s.alt || s.headline} style={{ width: '100%', aspectRatio: 2, borderRadius: radius.md, overflow: 'hidden', backgroundColor: c.sunken }}>
      {src ? <Image source={src} contentFit={s.objectFit === 'none' ? 'none' : s.objectFit === 'cover' ? 'cover' : 'contain'} style={{ width: '100%', height: '100%' }} /> : null}
      {words ? (
        // White words on a dark layer over the picture, as on the website, in both themes.
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, padding: space.md, gap: 2, justifyContent: v === 'top' ? 'flex-start' : v === 'bottom' ? 'flex-end' : 'center', alignItems: side, backgroundColor: `rgba(0,0,0,${s.overlayDarkness / 200})` }}>
          {s.eyebrow ? <Txt v="small" translate="no" style={{ color: '#ffffff' }}>{s.eyebrow}</Txt> : null}
          {s.headline ? <Txt v="heading" translate="no" style={{ color: '#ffffff' }}>{s.headline}</Txt> : null}
          {s.subtext ? <Txt v="small" translate="no" style={{ color: '#ffffff' }}>{s.subtext}</Txt> : null}
          {s.ctaLabel ? <View style={{ paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: radius.pill, backgroundColor: '#ffffff' }}><Txt v="small" translate="no" style={{ color: '#111111' }}>{s.ctaLabel}</Txt></View> : null}
        </View>
      ) : null}
    </View>
  );
}

export function SlideForm({ s, at, edit, onBusy, uploading, onDelete, onClose }: EditProps<Slide> & { s: Slide }) {
  const video = s.mediaType === 'video';
  return (
    <Screen title={`Banner ${at + 1}`} footer={<Foot wrong={slideProblem(s)} uploading={uploading} onClose={onClose} />}>
      <SlideView s={s} />
      <Card>
        <Toggle title="Customers see it" value={s.enabled} onChange={(enabled) => edit({ enabled })} />
        <Segments label="Kind" value={video ? 'video' : 'image'} options={[{ id: 'image', label: 'Picture' }, { id: 'video', label: 'Video' }]} onChange={(mediaType) => edit({ mediaType })} />
        {video ? (
          <>
            <MediaField label="Video" kind="video" hint="Under 5 MB, about 10 seconds, without sound." folder="banners" value={s.videoSrc} onChange={(videoSrc) => edit({ videoSrc })} onBusy={onBusy} />
            <Field label="Or the address of a video" hint="A link to an .mp4 or .webm file, or to YouTube or Vimeo." value={s.videoSrc} keyboardType="url" autoCapitalize="none" autoCorrect={false} onChangeText={(videoSrc) => edit({ videoSrc })} />
            <MediaField label="Picture before the video plays" folder="banners" maxWidth={2600} value={s.poster} onChange={(poster) => edit({ poster })} onBusy={onBusy} />
            <Toggle title="Plays by itself" value={s.videoAutoplay} onChange={(videoAutoplay) => edit({ videoAutoplay })} />
            <Toggle title="Starts again at the end" value={s.videoLoop} onChange={(videoLoop) => edit({ videoLoop })} />
            <Toggle title="Without sound" value={s.videoMuted} onChange={(videoMuted) => edit({ videoMuted })} />
          </>
        ) : <MediaField label="Picture" hint="2600 x 1300 is best." folder="banners" maxWidth={2600} value={s.src} onChange={(src) => edit({ src })} onBusy={onBusy} />}
        <Field label="What is in the picture?" hint="Read aloud to people who cannot see it." value={s.alt} maxLength={240} onChangeText={(alt) => edit({ alt })} />
        <Field label="Opens when pressed" placeholder="/r/…" value={s.href} keyboardType="url" autoCapitalize="none" autoCorrect={false} onChangeText={(href) => edit({ href })} />
      </Card>
      <Card>
        <Head>Words on the banner</Head>
        <Field label="Small line above" value={s.eyebrow} maxLength={60} onChangeText={(eyebrow) => edit({ eyebrow })} />
        <Field label="Big line" value={s.headline} maxLength={120} onChangeText={(headline) => edit({ headline })} />
        <Field label="Line below" value={s.subtext} maxLength={240} onChangeText={(subtext) => edit({ subtext })} />
        <Pick label="Where the words are" value={s.overlayPosition} options={PLACES} onChange={(overlayPosition) => edit({ overlayPosition })} />
        <NumberField label="Dark layer behind the words, in %" value={s.overlayDarkness} min={0} max={100} onChange={(overlayDarkness) => edit({ overlayDarkness })} />
      </Card>
      <Card>
        <Head>Button on the banner</Head>
        <Field label="Words on the button" hint="Empty means no button." value={s.ctaLabel} maxLength={40} onChangeText={(ctaLabel) => edit({ ctaLabel })} />
        <Field label="Button opens" hint="Empty means the same as the banner." value={s.ctaHref} keyboardType="url" autoCapitalize="none" autoCorrect={false} onChangeText={(ctaHref) => edit({ ctaHref })} />
        <Segments label="Look" value={s.ctaStyle} options={BUTTONS} onChange={(ctaStyle) => edit({ ctaStyle })} />
      </Card>
      <Card>
        <Head>Fine settings</Head>
        <Pick label="How it fills the banner" value={s.objectFit} options={FITS} onChange={(objectFit) => edit({ objectFit })} />
        <Field label="Part that always stays visible" hint="center, top, or for example 20% 80%" value={s.focalPoint} maxLength={40} autoCapitalize="none" onChangeText={(focalPoint) => edit({ focalPoint })} />
        <Field label="Colours while it loads" hint="Names of the website's own colour style. Leave it when you are not sure." value={s.fallback} maxLength={200} autoCapitalize="none" autoCorrect={false} onChangeText={(fallback) => edit({ fallback })} />
      </Card>
      <Button kind="plain" icon="trash-outline" title="Remove this banner" onPress={onDelete} />
    </Screen>
  );
}

export function TileForm({ t, at, edit, onBusy, uploading, onDelete, onClose }: EditProps<Tile> & { t: Tile }) {
  return (
    <Screen title={`Tile ${at + 1}`} footer={<Foot wrong={tileProblem(t)} uploading={uploading} onClose={onClose} />}>
      <Card>
        <Toggle title="Customers see it" value={t.enabled} onChange={(enabled) => edit({ enabled })} />
        <Field label="Name" value={t.label} maxLength={60} onChangeText={(label) => edit({ label })} />
        <MediaField label="Picture" folder="discovery" crop={[1, 1]} maxWidth={800} value={t.image} onChange={(image) => edit({ image })} onBusy={onBusy} />
        <Field label="What is in the picture?" hint="Read aloud to people who cannot see it." value={t.alt} maxLength={160} onChangeText={(alt) => edit({ alt })} />
        <Field label="Web address" hint={`/category/${tileSlug(t)}`} value={t.slug} maxLength={64} autoCapitalize="none" autoCorrect={false} onChangeText={(slug) => edit({ slug: slug.toLowerCase() })} />
      </Card>
      <Card>
        <Head>Its own page</Head>
        <Field label="Title" hint="Empty means the name of the tile." value={t.title} maxLength={80} onChangeText={(title) => edit({ title })} />
        <Field label="Short line under the title" value={t.tagline} maxLength={200} onChangeText={(tagline) => edit({ tagline })} />
        <MediaField label="Wide picture" hint="Empty means the picture of the tile." folder="discovery" maxWidth={2600} value={t.heroImage} onChange={(heroImage) => edit({ heroImage })} onBusy={onBusy} />
      </Card>
      <Card>
        <Head>Search engines</Head>
        <Field label="Title in search results" value={t.metaTitle} maxLength={120} onChangeText={(metaTitle) => edit({ metaTitle })} />
        <Field label="Text in search results" value={t.metaDescription} maxLength={300} multiline onChangeText={(metaDescription) => edit({ metaDescription })} />
      </Card>
      <Button kind="plain" icon="trash-outline" title="Remove this tile" onPress={onDelete} />
    </Screen>
  );
}

export function ColumnForm({ x, at, edit, onDelete, onClose }: Omit<EditProps<Column>, 'onBusy' | 'uploading'> & { x: Column }) {
  const put = (i: number, change: Partial<Column['links'][number]>) => edit({ links: x.links.map((l, n) => (n === i ? { ...l, ...change } : l)) });
  return (
    <Screen title={`Column ${at + 1}`} footer={<Foot wrong={columnProblem(x)} uploading={false} onClose={onClose} />}>
      <Card><Field label="Title" value={x.title} maxLength={60} onChangeText={(title) => edit({ title })} /></Card>
      {x.links.map((l, i) => (
        <Card key={i}>
          <Field label="Words to press" value={l.label} maxLength={60} onChangeText={(label) => put(i, { label })} />
          <Field label="Address" hint="/page or https://…" value={l.href} keyboardType="url" autoCapitalize="none" autoCorrect={false} onChangeText={(href) => put(i, { href })} />
          <Button small kind="plain" icon="trash-outline" title="Remove this link" style={{ minHeight: 48, alignSelf: 'flex-start' }} onPress={() => edit({ links: x.links.filter((_, n) => n !== i) })} />
        </Card>
      ))}
      {x.links.length < MAX.links && <Button kind="soft" icon="add" title="Add a link" onPress={() => edit({ links: [...x.links, { label: '', href: '' }] })} />}
      <Button kind="plain" icon="trash-outline" title="Remove this column" onPress={onDelete} />
    </Screen>
  );
}
