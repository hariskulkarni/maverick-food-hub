import { useState } from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Badge, Button, Card, Chips, IconButton, Note, Row, Screen, Sheet, Slider, Tap, Tick, Toggle, Txt, useFeedback } from '@/components/ui';
import { EVENT, repeatLabel } from '@/lib/alarm-words';
import { space, TOUCH, useTheme } from '@/lib/theme';
import * as alarm from '@/modules/kitchen-alarm';

/** Not 'changed': the server has nothing yet that changes an order after it was placed. */
const RINGS = alarm.ALERT_KINDS.filter((k) => k !== 'changed');
const BOOST: { id: alarm.AlarmSettings['boost']; label: string }[] = [{ id: 'off', label: 'Normal' }, { id: 'loud', label: 'Loud' }, { id: 'extra', label: 'Extra loud' }];
const OUTPUT: { id: alarm.AlarmSettings['output']; label: string }[] = [{ id: 'both', label: 'Both' }, { id: 'speaker', label: 'This tablet' }, { id: 'connected', label: 'Connected speaker' }];
const VOICES: { id: alarm.AlarmSettings['speechLang']; label: string; raw: true }[] = [{ id: 'en', label: 'English', raw: true }, { id: 'te', label: 'తెలుగు', raw: true }, { id: 'hi', label: 'हिन्दी', raw: true }];
const PICK_ERROR = { tooBig: 'This file is larger than 5 MB. Choose a shorter sound.', unreadable: 'This file cannot be played. Choose another one.' };

export default function Sounds() {
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const [s, setS] = useState(alarm.getSettings);
  const [list] = useState(alarm.sounds);
  const [open, setOpen] = useState<alarm.AlertKind | null>('newOrder');
  const [choosing, setChoosing] = useState<alarm.AlertKind | null>(null);
  const [picking, setPicking] = useState(false);
  const { available } = alarm.useAlarmState();

  const save = (change: alarm.AlarmSettingsChange) => setS(alarm.setSettings(change));
  const event = (kind: alarm.AlertKind, change: Partial<alarm.EventSettings>) => save({ events: { [kind]: change } });
  const nameOf = (id: string) => (id === 'own' ? s.ownSound?.name ?? 'My own sound' : list.find((x) => x.id === id)?.name ?? id);

  async function turn(kind: alarm.AlertKind, on: boolean) {
    if (kind === 'newOrder' && !on) {
      const yes = await ask({ title: 'Switch off the sound for new orders?', body: 'Nobody hears a new order on this tablet then. A red warning stays on every screen until you switch it on again.', yes: 'Switch it off', no: 'Keep it on', danger: true });
      if (yes === null) return;
    }
    event(kind, { on });
  }
  async function own() {
    setPicking(true);
    try {
      const r = await alarm.pickOwnSound();
      if ('error' in r) { if (r.error !== 'cancelled') toast(PICK_ERROR[r.error], 'danger'); return; }
      setS(alarm.getSettings());
      if (choosing) { event(choosing, { sound: 'own' }); alarm.preview('own', s.events[choosing].volume); }
      else toast('Your sound is ready. Choose it for an alert.');
    } catch { toast(PICK_ERROR.unreadable, 'danger'); } finally { setPicking(false); }
  }
  async function follow() {
    const yes = await ask({ title: 'Use the restaurant’s sounds again?', body: 'The sounds chosen on this tablet are replaced by the kitchen settings of your restaurant.', yes: 'Use them', no: 'Keep mine' });
    if (yes !== null) save({ followRestaurant: true });
  }

  const now = choosing && s.events[choosing];
  return (
    <Screen title="Sounds and alerts" sub="Only for this tablet">
      {!available && <Note tone="danger">This version of the app has no alarm. Orders do not ring here.</Note>}
      <Card><Row icon="shield-checkmark" tone="primary" title="Alarm check" sub="Is everything ready to ring? Try it here." onPress={() => router.push('/check')} /></Card>
      <Note tone="neutral">{s.followRestaurant ? 'The sounds follow the kitchen settings of your restaurant until you change something here.' : 'This tablet has its own sounds.'}</Note>
      {!s.followRestaurant && <Button kind="outline" icon="refresh" title="Use the restaurant’s sounds again" onPress={() => void follow()} />}

      <Txt v="heading" accessibilityRole="header">What rings</Txt>
      {RINGS.map((kind) => <EventCard key={kind} kind={kind} e={s.events[kind]} sound={nameOf(s.events[kind].sound)} open={open === kind} onOpen={() => setOpen(open === kind ? null : kind)} onTurn={(on) => void turn(kind, on)} onChange={(x) => event(kind, x)} onChoose={() => setChoosing(kind)} />)}

      <Txt v="heading" accessibilityRole="header">How loud</Txt>
      <Card>
        <Txt v="strong">Extra power</Txt>
        <Txt v="small" color="muted">Makes every sound louder than Android normally allows. “Extra loud” can sound rough on a small speaker.</Txt>
        <Wide><Chips value={s.boost} onChange={(boost) => { save({ boost }); alarm.preview(s.events.newOrder.sound, s.events.newOrder.volume); }} items={BOOST} /></Wide>
        <Txt v="strong">Play it on</Txt>
        <Txt v="small" color="muted">Only matters while a Bluetooth, USB or wired speaker is connected.</Txt>
        <Wide><Chips value={s.output} onChange={(output) => { save({ output }); alarm.preview(s.events.newOrder.sound, s.events.newOrder.volume); }} items={OUTPUT} /></Wide>
      </Card>

      <Txt v="heading" accessibilityRole="header">More than a sound</Txt>
      <Card>
        <Toggle title="Vibrate" value={s.vibrate} onChange={(vibrate) => save({ vibrate })} />
        <Toggle title="Flash the screen" sub="Not for people who react badly to flashing light" value={s.flashScreen} onChange={(flashScreen) => save({ flashScreen })} />
        <Toggle title="Flash the camera light" sub="Not for people who react badly to flashing light" value={s.flashLight} onChange={(flashLight) => save({ flashLight })} />
        <Toggle title="Say new orders aloud" sub="“New order, number 42, 5 dishes”" value={s.speakOrders} onChange={(speakOrders) => save({ speakOrders })} />
        <Toggle title="Say it when nobody answers" sub="One sentence after 2 and after 5 minutes" value={s.speakWaiting} onChange={(speakWaiting) => save({ speakWaiting })} />
        {(s.speakOrders || s.speakWaiting) && <><Txt v="strong">Language of the voice</Txt><Wide><Chips value={s.speechLang} onChange={(speechLang) => save({ speechLang })} items={VOICES} /></Wide></>}
      </Card>

      <Txt v="heading" accessibilityRole="header">My own sound</Txt>
      <Card>
        {s.ownSound ? <Row icon="musical-notes" raw title={s.ownSound.name} right={<IconButton icon="play" tone="primary" label="Play my own sound" onPress={() => alarm.preview('own', s.events.newOrder.volume)} />} /> : <Txt color="muted">A sound file from this tablet, up to 5 MB. Its first 15 seconds are played.</Txt>}
        <Button kind="outline" icon="folder-open" title={s.ownSound ? 'Choose another file' : 'Choose a file'} busy={picking} disabled={!available} onPress={() => void own()} />
      </Card>

      <Sheet open={!!choosing} onClose={() => { alarm.stopSound(); setChoosing(null); }} title={choosing ? EVENT[choosing].title : ''}>
        {choosing && now && (
          <>
            <Txt color="muted">Tap a sound to hear and choose it.</Txt>
            {list.map((x) => <SoundRow key={x.id} name={x.name} on={now.sound === x.id} onPress={() => { event(choosing, { sound: x.id }); alarm.preview(x.id, now.volume); }} onPlay={() => alarm.preview(x.id, now.volume)} />)}
            {s.ownSound && <SoundRow raw name={s.ownSound.name} on={now.sound === 'own'} onPress={() => { event(choosing, { sound: 'own' }); alarm.preview('own', now.volume); }} onPlay={() => alarm.preview('own', now.volume)} />}
            <Button kind="outline" icon="folder-open" title="Choose a file of this tablet" busy={picking} onPress={() => void own()} />
            <Button icon="checkmark" title="Done" onPress={() => { alarm.stopSound(); setChoosing(null); }} />
          </>
        )}
      </Sheet>
    </Screen>
  );
}

/** Chips scroll from edge to edge of the card. */
const Wide = ({ children }: { children: React.ReactNode }) => <View style={{ marginHorizontal: -space.lg }}>{children}</View>;

function SoundRow({ name, raw, on, onPress, onPlay }: { name: string; raw?: boolean; on: boolean; onPress: () => void; onPlay: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <View style={{ flex: 1 }}><Tick radio raw={raw} title={name} on={on} onPress={onPress} /></View>
      <IconButton icon="play" tone="primary" label={`Play ${name}`} onPress={onPlay} />
    </View>
  );
}

function EventCard({ kind, e, sound, open, onOpen, onTurn, onChange, onChoose }: {
  kind: alarm.AlertKind; e: alarm.EventSettings; sound: string; open: boolean; onOpen: () => void; onTurn: (on: boolean) => void; onChange: (x: Partial<alarm.EventSettings>) => void; onChoose: () => void;
}) {
  const { c } = useTheme();
  const { title, about, icon } = EVENT[kind];
  const [level, setLevel] = useState<number | null>(null);
  const shown = level ?? e.volume;
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Tap onPress={onOpen} accessibilityLabel={title} accessibilityState={{ expanded: open }} style={{ flex: 1, minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Ionicons name={icon} size={28} color={e.on ? c.primary : c.muted} />
          <View style={{ flex: 1 }}>
            <Txt v="heading">{title}</Txt>
            {e.on ? <Txt v="small" color="muted">{`${sound}, ${e.volume}%`}</Txt> : <Badge text="Off" icon="volume-mute" tone={kind === 'newOrder' ? 'danger' : 'neutral'} />}
          </View>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={24} color={c.muted} />
        </Tap>
        <IconButton icon="play" tone="primary" label={`Play: ${title}`} onPress={() => alarm.preview(e.sound, e.volume)} />
      </View>
      {open && (
        <>
          <Txt color="muted">{about}</Txt>
          <Toggle title="Sound" value={e.on} onChange={onTurn} />
          {e.on && (
            <>
              <Row icon="musical-note" title={sound} sub="Change the sound" onPress={onChoose} />
              <Txt v="strong">Volume</Txt>
              <Slider label={`Volume: ${title}`} value={shown} onChange={(v) => { setLevel(v); alarm.preview(e.sound, v); }} onDone={(volume) => { setLevel(null); onChange({ volume }); }} />
              {kind === 'newOrder' && shown < 50 && <Note>This is quiet for a kitchen. Somebody must still hear it beside a running fan.</Note>}
              <Txt v="strong">Ring again</Txt>
              <Wide><Chips value={String(e.repeat)} onChange={(v) => onChange({ repeat: alarm.REPEATS.find((r) => String(r) === v)! })} items={alarm.REPEATS.map((r) => ({ id: String(r), label: repeatLabel(r) }))} /></Wide>
            </>
          )}
        </>
      )}
    </Card>
  );
}
