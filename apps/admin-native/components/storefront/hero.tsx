/** The top of the page: banner or slides, the line above it and the line of facts under it. */
import { View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Pick, Segments } from '@/components/menu/parts';
import { Button, Field, Toggle, Txt } from '@/components/ui';
import { picture } from '@/lib/menu';
import { bannerOnPhone, COLOUR, MAX_SLIDES, PHONE, type Block, type Config, type Slide } from '@/lib/storefront';
import { radius, space, useTheme } from '@/lib/theme';
import { Colour, LinkField, Media, NumberField, Ordered, Part, PlayRules, type Change, type Play } from './parts';
import type { StorefrontPage } from './use';

export interface Draft {
  cfg: Config; page: StorefrontPage;
  set: <K extends keyof Config>(group: K, patch: Partial<Config[K]>) => void;
  setSlides: (f: (slides: Slide[]) => Slide[]) => void;
  setBlocks: (f: (blocks: Block[]) => Block[]) => void;
  /** Nothing is saved, moved or removed while a picture is on its way. */
  onBusy: (busy: boolean) => void;
  sending: boolean;
}
const KINDS = [{ id: 'image', label: 'Picture' }, { id: 'video', label: 'Video' }] as const;
const HALF = 0.5;

function Preview({ cfg, page }: Pick<Draft, 'cfg' | 'page'>) {
  const { c } = useTheme();
  const { hero } = cfg;
  const b = bannerOnPhone(hero.width, hero.height);
  const slide = hero.slides[0];
  const shown = hero.type === 'carousel' ? (slide?.mediaType === 'video' ? slide.poster || slide.src : slide?.src) : hero.coverMediaType === 'video' ? hero.coverPoster || page.coverImageUrl : page.coverImageUrl;
  return (
    <View style={{ alignItems: 'center', gap: space.sm }}>
      <View accessible accessibilityLabel="How the top looks on a phone" style={{ width: PHONE.width * HALF, height: PHONE.height * HALF, borderRadius: radius.lg, borderWidth: 2, borderColor: c.border, backgroundColor: c.bg, overflow: 'hidden', alignItems: 'center' }}>
        <View style={{ width: b.width * HALF, height: b.height * HALF, backgroundColor: c.primarySoft, borderRadius: b.rounded ? 6 : 0, overflow: 'hidden' }}>
          {shown ? <Image source={picture(shown)} contentFit={hero.imageFit as 'cover' | 'contain' | 'scale-down'} contentPosition={hero.imagePosition as 'center'} style={{ flex: 1 }} /> : null}
        </View>
        {[0, 1, 2, 3].map((i) => <View key={i} style={{ width: '88%', height: 46, marginTop: space.sm, borderRadius: radius.sm, backgroundColor: c.sunken }} />)}
      </View>
      <Txt v="small" color="muted">About how the top looks on a phone</Txt>
    </View>
  );
}

function SlideForm({ s, change, onBusy }: { s: Slide; change: Change<Slide>; onBusy: (b: boolean) => void }) {
  const video = s.mediaType === 'video';
  return (
    <>
      <Segments label="This slide shows" value={s.mediaType ?? 'image'} options={[...KINDS]} onChange={(mediaType) => change({ mediaType })} />
      {video ? (
        <>
          <Media kind="video" label="Video" value={s.videoSrc} onChange={(videoSrc) => change({ videoSrc })} onBusy={onBusy} />
          <Media label="Picture until the video starts" value={s.poster} onChange={(poster) => change({ poster })} onBusy={onBusy} />
          <PlayRules value={{ autoplay: s.videoAutoplay, loop: s.videoLoop, muted: s.videoMuted }} onChange={(p) => change(play(p, 'video'))} />
        </>
      ) : <Media label="Picture" value={s.src} onChange={(src) => change({ src })} onBusy={onBusy} />}
      <Field label="Large words (optional)" value={s.headline ?? ''} maxLength={120} onChangeText={(headline) => change({ headline })} />
      <Field label="Small words (optional)" value={s.subtext ?? ''} maxLength={240} multiline onChangeText={(subtext) => change({ subtext })} />
      <Field label="Words on the button (optional)" value={s.ctaLabel ?? ''} maxLength={40} onChangeText={(ctaLabel) => change({ ctaLabel })} />
      <LinkField label="What the button opens (optional)" hint="A web address, or a page of the site such as /menu" value={s.ctaHref} onChange={(ctaHref) => change({ ctaHref })} />
    </>
  );
}
/** { autoplay: true } becomes { videoAutoplay: true }, or { coverVideoAutoplay: true }. */
const play = (p: Play, before: 'video' | 'coverVideo') => Object.fromEntries(Object.entries(p).map(([k, v]) => [`${before}${k[0].toUpperCase()}${k.slice(1)}`, v]));

export function HeroSection({ cfg, page, set, setSlides, onBusy, sending }: Draft) {
  const router = useRouter();
  const { hero, announcement: a, infoBar: info } = cfg;
  const good = COLOUR.test(a.bgColor) && COLOUR.test(a.textColor);
  return (
    <>
      <Part title="Banner" sub="The large picture at the top of your page.">
        <Segments label="Kind" value={hero.type} options={[{ id: 'cover', label: 'One picture or video' }, { id: 'carousel', label: 'Slides' }]} onChange={(type) => set('hero', { type })} />
        <Preview cfg={cfg} page={page} />
        {hero.type === 'cover' && (
          <>
            <Segments label="It shows" value={hero.coverMediaType ?? 'image'} options={[...KINDS]} onChange={(coverMediaType) => set('hero', { coverMediaType })} />
            {hero.coverMediaType === 'video' ? (
              <>
                <Media kind="video" label="Video" value={hero.coverVideoSrc} onChange={(coverVideoSrc) => set('hero', { coverVideoSrc })} onBusy={onBusy} />
                <Media label="Picture until the video starts" value={hero.coverPoster} onChange={(coverPoster) => set('hero', { coverPoster })} onBusy={onBusy} />
                <PlayRules value={{ autoplay: hero.coverVideoAutoplay, loop: hero.coverVideoLoop, muted: hero.coverVideoMuted }} onChange={(p) => set('hero', play(p, 'coverVideo'))} />
              </>
            ) : (
              <>
                <Txt color="muted">{page.coverImageUrl ? 'This is the large photo of your restaurant.' : 'Your restaurant has no large photo yet.'}</Txt>
                <Button kind="outline" icon="image-outline" title={page.coverImageUrl ? 'Change the large photo' : 'Add the large photo'} onPress={() => router.push('/r/settings/profile')} />
              </>
            )}
          </>
        )}
        {hero.type === 'carousel' && (
          <>
            <Ordered items={hero.slides} name={(i) => `Slide ${i + 1}`} about={(s) => s.headline || (s.mediaType === 'video' ? 'Video' : 'Picture')} onChange={setSlides} locked={sending}>
              {(s, change) => <SlideForm s={s} change={change} onBusy={onBusy} />}
            </Ordered>
            {hero.slides.length === 0 && <Txt color="muted">There are no slides yet.</Txt>}
            {hero.slides.length < MAX_SLIDES ? <Button kind="soft" icon="add" title="Add a slide" disabled={sending} onPress={() => setSlides((l) => [...l, { src: '' }])} /> : <Txt v="small" color="muted">{`${MAX_SLIDES} slides is the most.`}</Txt>}
            <Segments label="How slides change" value={hero.transition} options={[{ id: 'slide', label: 'Slide' }, { id: 'fade', label: 'Fade' }, { id: 'zoom', label: 'Zoom' }]} onChange={(transition) => set('hero', { transition })} />
            <NumberField label="Seconds for each slide" hint="0 means slides change only by hand." value={Math.round(hero.autoplayMs / 1000)} min={0} max={30} onChange={(n) => set('hero', { autoplayMs: n * 1000 })} />
          </>
        )}
      </Part>

      <Part title="Size of the banner">
        <Pick label="Width" value={hero.width} options={page.choices.width} onChange={(width) => set('hero', { width })} />
        <Pick label="Height" value={hero.height} options={page.choices.height} onChange={(height) => set('hero', { height })} />
        <Pick label="How the photo fills its place" value={hero.imageFit} options={page.choices.fit} onChange={(imageFit) => set('hero', { imageFit })} />
        <Pick label="Part of the photo to keep in view" value={hero.imagePosition} options={page.choices.position} onChange={(imagePosition) => set('hero', { imagePosition })} />
      </Part>

      <Part title="News line" sub="A thin line at the very top of your page. Customers can close it.">
        <Toggle title="Show the news line" value={a.enabled} onChange={(enabled) => set('announcement', { enabled })} />
        {a.enabled && (
          <>
            <View style={{ backgroundColor: good ? a.bgColor : undefined, borderRadius: radius.sm, padding: space.md }}>
              <Txt v="small" translate="no" style={[{ textAlign: 'center' }, good && { color: a.textColor }]}>{`${a.text || '...'}${a.linkLabel ? ` · ${a.linkLabel}` : ''}`}</Txt>
            </View>
            <Field label="Message" value={a.text} maxLength={240} multiline onChangeText={(text) => set('announcement', { text })} />
            <Field label="Words of the link (optional)" value={a.linkLabel} maxLength={60} onChangeText={(linkLabel) => set('announcement', { linkLabel })} />
            <LinkField label="What the link opens (optional)" hint="A web address, or a page of the site such as /menu" value={a.linkHref} onChange={(linkHref) => set('announcement', { linkHref })} />
            <Colour label="Colour of the line" value={a.bgColor} onChange={(bgColor) => set('announcement', { bgColor })} />
            <Colour label="Colour of the words" value={a.textColor} onChange={(textColor) => set('announcement', { textColor })} />
          </>
        )}
      </Part>

      <Part title="Facts under the banner" sub="The rating comes from real reviews and shows once there are enough of them.">
        <View>
          <Toggle title="Open or closed" value={info.showOpen} onChange={(showOpen) => set('infoBar', { showOpen })} />
          <Toggle title="Delivery time" value={info.showEta} onChange={(showEta) => set('infoBar', { showEta })} />
          <Toggle title="Rating and reviews" value={info.showRating} onChange={(showRating) => set('infoBar', { showRating })} />
          <Toggle title="City" value={info.showLocation} onChange={(showLocation) => set('infoBar', { showLocation })} />
          <Toggle title="Verified mark" value={info.showVerified} onChange={(showVerified) => set('infoBar', { showVerified })} />
        </View>
        <Pick label="Where the delivery time comes from" value={info.etaMode} onChange={(etaMode) => set('infoBar', { etaMode })} options={[
          { id: 'auto', label: 'Automatic', sub: 'Worked out for the place of each customer' }, { id: 'range', label: 'Always the same minutes', sub: 'From the shortest to the longest' }, { id: 'fixed', label: 'My own words' },
        ]} />
        {info.etaMode === 'fixed'
          ? <Field label="Words for the delivery time" value={info.etaFixedLabel} maxLength={40} onChangeText={(etaFixedLabel) => set('infoBar', { etaFixedLabel })} />
          : (
            <>
              <NumberField label="Shortest time in minutes" value={info.etaRangeMin} min={1} max={240} onChange={(etaRangeMin) => set('infoBar', { etaRangeMin })} />
              <NumberField label="Longest time in minutes" value={info.etaRangeMax} min={1} max={240} onChange={(etaRangeMax) => set('infoBar', { etaRangeMax })} />
              {info.etaRangeMin > info.etaRangeMax && <Txt v="small" color="warning">The shortest time is longer than the longest time.</Txt>}
            </>
          )}
      </Part>
    </>
  );
}
