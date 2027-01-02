import { useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Badge, Button, Card, Chips, IconButton, Note, Row, Screen, Sheet, Slider, Tap, Tick, Toggle, Txt, useFeedback } from '@/components/ui';
import { EVENT, repeatLabel } from '@/lib/alarm-words';
import { space, TOUCH, useTheme } from '@/lib/theme';
import * as alarm from '@/modules/kitchen-alarm';

const VIBRATION: { id: alarm.EventSettings['vibrate']; label: string }[] = [{ id: 'off', label: 'Off' }, { id: 'normal', label: 'Normal' }, { id: 'strong', label: 'Strong' }];
const BOOST: { id: alarm.AlarmSettings['boost']; label: string }[] = [{ id: 'off', label: 'Normal' }, { id: 'loud', label: 'Loud' }, { id: 'extra', label: 'Extra loud' }];
const OUTPUT: { id: alarm.AlarmSettings['output']; label: string }[] = [{ id: 'both', label: 'Both' }, { id: 'speaker', label: 'This tablet' }, { id: 'connected', label: 'Connected speaker' }];
const VOICES: { id: alarm.AlarmSettings['speechLang']; label: string; raw: true }[] = [{ id: 'en', label: 'English', raw: true }, { id: 'te', label: 'తెలుగు', raw: true }, { id: 'hi', label: 'हिन्दी', raw: true }];
const PICK_ERROR = {
  tooBig: 'This file is larger than 10 MB. Choose a shorter sound.', unreadable: 'This sound cannot be played here. Choose another one.',
  noSpace: 'This tablet has no space left for the sound.', noPicker: 'This tablet has no list to choose from. Use one of our sounds.',
};

export default function Sounds() {
  const router = useRouter();
  const { ask } = useFeedback();
  const [s, setS] = useState(alarm.getSettings);
  const [list] = useState(alarm.sounds);
  const [open, setOpen] = useState<alarm.AlertKind | null>('newOrder');
  const [choosing, setChoosing] = useState<alarm.AlertKind | null>(null);
  const [picking, setPicking] = useState<'file' | 'tablet' | null>(null);
  /** Inside the sheet: a message at the top would be behind it. */
  const [refused, setRefused] = useState<string | null>(null);
  const { available } = alarm.useAlarmState();

  const save = (change: alarm.AlarmSettingsChange) => setS(alarm.setSettings(change));
  const event = (kind: alarm.AlertKind, change: Partial<alarm.EventSettings>) => save({ events: { [kind]: change } });
  const nameOf = (id: string) => list.find((x) => x.id === id)?.name ?? s.ownSounds.find((x) => x.id === id)?.name ?? 'My own sound';

  async function pick(kind: alarm.AlertKind, from: 'file' | 'tablet') {
    alarm.stopSound();
    setPicking(from);
    setRefused(null);
    try {
      const r = await alarm.pickSound(kind, from);
      if ('error' in r) { if (r.error !== 'cancelled') setRefused(PICK_ERROR[r.error]); return; }
      const next = alarm.getSettings();
      setS(next);
      alarm.preview(next.events[kind]);
    } catch { setRefused(PICK_ERROR.unreadable); } finally { setPicking(null); }
  }
  function done() { alarm.stopSound(); setChoosing(null); setRefused(null); setS(alarm.tidySounds()); }
  async function standard() {
    const yes = await ask({ title: 'Back to standard?', body: 'Everything on this page becomes as it was after the install. Your own sounds are removed from the app.', yes: 'Back to standard', no: 'Keep mine' });
    if (yes !== null) setS(alarm.reset());
  }
  async function follow() {
    const yes = await ask({ title: 'Use the restaurant’s sounds again?', body: 'The sounds chosen on this tablet are replaced by the kitchen settings of your restaurant.', yes: 'Use them', no: 'Keep mine' });
    if (yes !== null) { save({ followRestaurant: true }); setS(alarm.tidySounds()); }
  }

  const now = choosing && s.events[choosing];
  const choose = (kind: alarm.AlertKind, sound: string) => { event(kind, { sound }); alarm.preview({ ...s.events[kind], sound }); };
  return (
    <Screen title="Sounds and alerts" sub="Only for this tablet">
      {!available && <Note tone="danger">This version of the app has no alarm. Orders do not ring here.</Note>}
      <Card><Row icon="shield-checkmark" tone="primary" title="Alarm check" sub="Is everything ready to ring? Try it here." onPress={() => router.push('/check')} /></Card>
      <Note tone="neutral">{s.followRestaurant ? 'The sounds follow the kitchen settings of your restaurant until you change something here.' : 'This tablet has its own sounds.'}</Note>
      {!s.followRestaurant && <Button kind="outline" icon="refresh" title="Use the restaurant’s sounds again" onPress={() => void follow()} />}

      <Txt v="heading" accessibilityRole="header">What rings</Txt>
      {alarm.ALERT_KINDS.map((kind) => <EventCard key={kind} kind={kind} e={s.events[kind]} vibrates={s.canVibrate} own={s.ownSounds.some((x) => x.id === s.events[kind].sound)} sound={nameOf(s.events[kind].sound)} open={open === kind} onOpen={() => setOpen(open === kind ? null : kind)} onChange={(x) => event(kind, x)} onChoose={() => setChoosing(kind)} />)}

      <Txt v="heading" accessibilityRole="header">How loud</Txt>
      <Card>
        <Txt v="strong">Extra power</Txt>
        <Txt v="small" color="muted">Makes every sound louder than Android normally allows. “Extra loud” can sound rough on a small speaker.</Txt>
        <Wide><Chips value={s.boost} onChange={(boost) => { save({ boost }); alarm.preview(s.events.newOrder); }} items={BOOST} /></Wide>
        <Txt v="strong">Play it on</Txt>
        <Txt v="small" color="muted">Only matters while a Bluetooth, USB or wired speaker is connected.</Txt>
        <Wide><Chips value={s.output} onChange={(output) => { save({ output }); alarm.preview(s.events.newOrder); }} items={OUTPUT} /></Wide>
      </Card>

      <Txt v="heading" accessibilityRole="header">More than a sound</Txt>
      <Card>
        <Toggle title="Flash the screen" sub="Not for people who react badly to flashing light" value={s.flashScreen} onChange={(flashScreen) => save({ flashScreen })} />
        <Toggle title="Flash the camera light" sub="Not for people who react badly to flashing light" value={s.flashLight} onChange={(flashLight) => save({ flashLight })} />
        <Toggle title="Say new orders aloud" sub="“New order, number 42, 5 dishes”" value={s.speakOrders} onChange={(speakOrders) => save({ speakOrders })} />
        <Toggle title="Say it when nobody answers" sub="One sentence after 2 and after 5 minutes" value={s.speakWaiting} onChange={(speakWaiting) => save({ speakWaiting })} />
        {(s.speakOrders || s.speakWaiting) && <><Txt v="strong">Language of the voice</Txt><Wide><Chips value={s.speechLang} onChange={(speechLang) => save({ speechLang })} items={VOICES} /></Wide></>}
      </Card>

      <Button kind="outline" icon="refresh" title="Back to standard" disabled={!available} onPress={() => void standard()} />

      <Sheet open={!!choosing} onClose={done} title={choosing ? EVENT[choosing].title : ''}>
        {choosing && now && (
          <>
            <Txt color="muted">Tap a sound to hear and choose it.</Txt>
            <Txt v="strong" accessibilityRole="header">From this tablet</Txt>
            {s.ownSounds.map((x) => <SoundRow key={x.id} raw name={x.name} on={now.sound === x.id} onPress={() => choose(choosing, x.id)} onPlay={() => alarm.preview({ ...now, sound: x.id })} onRemove={() => { alarm.stopSound(); setS(alarm.removeSound(x.id)); }} />)}
            <Button kind="outline" icon="phone-portrait" title="Tablet sounds" busy={picking === 'tablet'} disabled={!!picking} onPress={() => void pick(choosing, 'tablet')} />
            <Button kind="outline" icon="folder-open" title="My own file" busy={picking === 'file'} disabled={!!picking} onPress={() => void pick(choosing, 'file')} />
            {refused && <View accessibilityLiveRegion="assertive"><Note tone="danger">{refused}</Note></View>}
            <Txt v="small" color="muted">MP3 or another sound file, up to 10 MB. Its first 30 seconds are played. It stays on this tablet.</Txt>
            <Txt v="strong" accessibilityRole="header">Our sounds</Txt>
            {list.map((x) => <SoundRow key={x.id} name={x.name} on={now.sound === x.id} onPress={() => choose(choosing, x.id)} onPlay={() => alarm.preview({ ...now, sound: x.id })} />)}
            <Button icon="checkmark" title="Done" onPress={done} />
          </>
        )}
      </Sheet>
    </Screen>
  );
}

/** Chips scroll from edge to edge of the card. */
const Wide = ({ children }: { children: React.ReactNode }) => <View style={{ marginHorizontal: -space.lg }}>{children}</View>;

function SoundRow({ name, raw, on, onPress, onPlay, onRemove }: { name: string; raw?: boolean; on: boolean; onPress: () => void; onPlay: () => void; onRemove?: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <View style={{ flex: 1 }}><Tick radio raw={raw} title={name} on={on} onPress={onPress} /></View>
      <IconButton icon="play" tone="primary" label={`Play ${name}`} onPress={onPlay} />
      {onRemove && <IconButton icon="trash" label={`Remove ${name}`} onPress={onRemove} />}
    </View>
  );
}

function EventCard({ kind, e, sound, own, vibrates, open, onOpen, onChange, onChoose }: {
  kind: alarm.AlertKind; e: alarm.EventSettings; sound: string; /** The sound is one from this tablet. */ own: boolean; vibrates: boolean; open: boolean; onOpen: () => void; onChange: (x: Partial<alarm.EventSettings>) => void; onChoose: () => void;
}) {
  const { c } = useTheme();
  const { title, about, icon } = EVENT[kind];
  const [level, setLevel] = useState<number | null>(null);
  const shown = level ?? e.volume;
  const vital = alarm.VITAL.includes(kind);
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Tap onPress={onOpen} accessibilityLabel={title} accessibilityState={{ expanded: open }} style={{ flex: 1, minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Ionicons name={icon} size={28} color={e.on ? c.primary : c.muted} />
          <View style={{ flex: 1 }}>
            <Txt v="heading">{title}</Txt>
            {e.on ? <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}><Txt v="small" color="muted" translate={own ? 'no' : undefined}>{sound}</Txt><Txt v="small" color="muted">{`, ${e.volume}%`}</Txt></View> : <Badge text="Off" icon="volume-mute" tone={kind === 'newOrder' ? 'danger' : 'neutral'} />}
          </View>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={24} color={c.muted} />
        </Tap>
        <IconButton icon="play" tone="primary" label={`Play: ${title}`} onPress={() => alarm.preview(e)} />
      </View>
      {open && (
        <>
          <Txt color="muted">{about}</Txt>
          {(!vital || !e.on) && <Toggle title="Sound" value={e.on} onChange={(on) => onChange({ on })} />}
          {e.on && (
            <>
              <Row icon="musical-note" title={sound} raw={own} sub={own ? undefined : 'Change the sound'} onPress={onChoose} />
              {own && vital && <Note>Tap play and listen from where you cook. The app cannot tell when your own sound is too quiet.</Note>}
              <Txt v="strong">Volume</Txt>
              <Slider label={`Volume: ${title}`} min={vital ? alarm.VOLUME_FLOOR : undefined} value={shown} onChange={(v) => { setLevel(v); alarm.preview({ ...e, volume: v, vibrate: 'off' }); }} onDone={(volume) => { setLevel(null); onChange({ volume }); }} />
              {vital && <Txt v="small" color="muted">{`Never off and never below ${alarm.VOLUME_FLOOR}%: an order that nobody hears is lost.`}</Txt>}
              {vibrates && <><Txt v="strong">Vibration</Txt><Wide><Chips value={e.vibrate} onChange={(vibrate) => { onChange({ vibrate }); alarm.preview({ ...e, vibrate }); }} items={VIBRATION} /></Wide></>}
              <Txt v="strong">Ring again</Txt>
              <Wide><Chips value={String(e.repeat)} onChange={(v) => onChange({ repeat: alarm.REPEATS.find((r) => String(r) === v)! })} items={alarm.REPEATS.map((r) => ({ id: String(r), label: repeatLabel(r) }))} /></Wide>
            </>
          )}
        </>
      )}
    </Card>
  );
}
