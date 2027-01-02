import { useState } from 'react';
import { View } from 'react-native';
import * as Print from 'expo-print';
import { useRouter } from 'expo-router';
import { Pick, Segments } from '@/components/menu/parts';
import { useEdit, useSave } from '@/components/settings/form';
import { KitchenPreview } from '@/components/storefront/kitchen-preview';
import { NumberField, Part } from '@/components/storefront/parts';
import { useTone } from '@/components/storefront/sound';
import { STOREFRONT, useStorefront } from '@/components/storefront/use';
import { Button, Field, IconButton, Row, Screen, Toggle, Txt, useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { COLUMN_CHOICES, COPIES, kitchenProblem, LINE_MAX, MINUTES_MAX, REPEATS, SHOWN, TONES, VOLUME_MIN, type KitchenSettings, type Tone } from '@/lib/kitchen';
import { pagePoints } from '@/lib/receipts';
import { space } from '@/lib/theme';

const TONE: Record<Tone, string> = { classic: 'Standard', bell: 'Bell', chime: 'Chime', beep: 'Double beep', alarm: 'Alarm' };
const SIZES = { S: 'Small', M: 'Medium', L: 'Large', XL: 'Extra large' };
const SHOW_HINT: Partial<Record<keyof typeof SHOWN, string>> = {
  logo: 'Small and black, beside the title.', orderNotes: 'Customers often write allergies here. Recommended: on.', customerPhone: 'Recommended: off. The kitchen does not need it, and tickets get left lying around.',
};

export default function Kitchen() {
  const load = useStorefront();
  const router = useRouter();
  const { toast } = useFeedback();
  const play = useTone();
  const { v, dirty, set, reset } = useEdit(load.data?.kitchen);
  const { busy, save } = useSave(dirty);
  const [printing, setPrinting] = useState(false);
  const wrong = v ? kitchenProblem(v) : null;

  const go = async () => {
    const done = await save(async () => {
      await api('/api/admin/storefront/kitchen', { method: 'PATCH', json: { restaurantId: load.data!.restaurantId, settings: v } });
      await load.reload();
    }, 'Saved. Open kitchen screens change within 15 seconds.', 'stay');
    if (done) reset();
  };
  const sample = async () => {
    setPrinting(true);
    try {
      const { html } = await api<{ html: string }>(`${STOREFRONT}/ticket`, { method: 'POST', json: { ticket: v!.ticket } });
      await Print.printAsync({ html, ...pagePoints(html) });
    } catch (e) { toast(e instanceof ApiError ? e.message : 'The phone could not print this. Try again.', 'danger'); } finally { setPrinting(false); }
  };

  if (!v) return <Screen title="Kitchen and KOT" back load={load} />;
  const { sounds, screen, ticket } = v;
  const setSounds = (p: Partial<KitchenSettings['sounds']>) => set({ sounds: { ...sounds, ...p } });
  const setScreen = (p: Partial<KitchenSettings['screen']>) => set({ screen: { ...screen, ...p } });
  const setTicket = (p: Partial<KitchenSettings['ticket']>) => set({ ticket: { ...ticket, ...p } });
  const hear = (tone: Tone) => { play(tone, sounds.volume).catch(() => toast('This phone did not play the sound.', 'danger')); };
  const tone = (key: 'newOrder' | 'cancelled' | 'riderArrived') => sounds[key].on && (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
      <View style={{ flex: 1 }}><Pick label="Sound" value={sounds[key].tone} options={TONES.map((id) => ({ id, label: TONE[id] }))} onChange={(t) => { setSounds({ [key]: { ...sounds[key], tone: t } }); hear(t); }} /></View>
      <IconButton icon="volume-high-outline" label="Hear the sound" tone="primary" onPress={() => hear(sounds[key].tone)} />
    </View>
  );
  const volume = (by: number) => setSounds({ volume: Math.min(100, Math.max(VOLUME_MIN, sounds.volume + by)) });

  return (
    <Screen title="Kitchen and KOT" sub={load.data?.name} back load={load}
      footer={<>{wrong ? <Txt v="small" color="danger" accessibilityLiveRegion="polite">{wrong}</Txt> : null}<Button title="Save kitchen settings" busy={busy} disabled={!dirty || !!wrong} onPress={() => void go()} /></>}>
      <Part title="Sounds" sub="Played on the kitchen screen.">
        <View style={{ gap: 6 }}>
          <Txt v="small">Volume</Txt>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <IconButton icon="remove-circle-outline" label="Quieter" onPress={() => volume(-10)} />
            <Txt v="title" num accessibilityLiveRegion="polite">{`${sounds.volume}%`}</Txt>
            <IconButton icon="add-circle-outline" label="Louder" onPress={() => volume(10)} />
          </View>
          <Txt v="small" color="muted">Turn up the tablet or computer in the kitchen too. This can only go as loud as that device is set.</Txt>
        </View>
        <Toggle title="New order" sub="If you turn this off, a new order makes no sound on the kitchen screen." value={sounds.newOrder.on} onChange={(on) => setSounds({ newOrder: { ...sounds.newOrder, on } })} />
        {tone('newOrder')}
        {sounds.newOrder.on && (
          <>
            <Pick label="Repeat" value={String(sounds.newOrder.repeat)} options={REPEATS.map((r) => ({ id: String(r), label: r === 'once' ? 'Play once' : `Every ${r} seconds` }))}
              onChange={(r) => setSounds({ newOrder: { ...sounds.newOrder, repeat: REPEATS.find((x) => String(x) === r)! } })} />
            <Txt v="small" color="muted">It repeats until the order is accepted on that screen or somebody taps Acknowledge. Recommended: every 5 seconds.</Txt>
          </>
        )}
        <Toggle title="Order cancelled" sub="Plays once and shows a message. Recommended: on, with another sound than new orders." value={sounds.cancelled.on} onChange={(on) => setSounds({ cancelled: { ...sounds.cancelled, on } })} />
        {tone('cancelled')}
        <Toggle title="Rider has arrived" sub="Plays once and shows a message when the rider reaches the restaurant. Recommended: on." value={sounds.riderArrived.on} onChange={(on) => setSounds({ riderArrived: { ...sounds.riderArrived, on } })} />
        {tone('riderArrived')}
      </Part>

      <Part title="Kitchen screen">
        <KitchenPreview screen={screen} />
        <Segments label="Text size" value={screen.textSize} options={(['S', 'M', 'L', 'XL'] as const).map((id) => ({ id, label: SIZES[id] }))} onChange={(textSize) => setScreen({ textSize })} />
        <Segments label="Colours" value={screen.theme} options={[{ id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }, { id: 'device', label: 'Same as the device' }]} onChange={(theme) => setScreen({ theme })} />
        <Segments label="Orders in a row" value={screen.columns} options={COLUMN_CHOICES.map((id) => ({ id, label: id === 'auto' ? 'Automatic' : String(id) }))} onChange={(columns) => setScreen({ columns })} />
        <Txt v="small" color="muted">Automatic keeps New, Accepted, Preparing and Ready in columns. A number puts them one below the other with that many orders in a row. Small screens show fewer.</Txt>
        <Toggle title="Flash new orders" sub="A slow flash until the order is accepted. Recommended: on." value={screen.flashNew} onChange={(flashNew) => setScreen({ flashNew })} />
        <Toggle title="Choose when orders turn yellow and red" sub="When off, a new order turns red after 5 minutes and an accepted one after 25. Recommended: on, yellow at 10 and red at 15." value={screen.ageColours} onChange={(ageColours) => setScreen({ ageColours })} />
        {screen.ageColours && (
          <>
            <NumberField label="Yellow after (minutes)" value={screen.yellowMin} min={1} max={MINUTES_MAX} onChange={(yellowMin) => setScreen({ yellowMin })} />
            <NumberField label="Red after (minutes)" value={screen.redMin} min={1} max={MINUTES_MAX} onChange={(redMin) => setScreen({ redMin })} />
          </>
        )}
        <Toggle title="Show the customer's name" value={screen.showCustomer} onChange={(showCustomer) => setScreen({ showCustomer })} />
        <Toggle title="Keep the screen awake" sub="The tablet does not go to sleep while the kitchen screen is open. Recommended: on, with the tablet plugged in." value={screen.keepAwake} onChange={(keepAwake) => setScreen({ keepAwake })} />
      </Part>

      <Part title="Kitchen ticket (KOT)" sub="Choose the same paper in the settings of your printer.">
        <Segments label="Paper" value={ticket.paper} options={[{ id: '58', label: '58 mm roll' }, { id: '80', label: '80 mm roll' }, { id: 'A4', label: 'A4 sheet' }]} onChange={(paper) => setTicket({ paper })} />
        <Segments label="Text size" value={ticket.textSize} options={(['S', 'M', 'L'] as const).map((id) => ({ id, label: SIZES[id] }))} onChange={(textSize) => setTicket({ textSize })} />
        <View>
          <Txt v="small">Show on the ticket</Txt>
          {(Object.keys(SHOWN) as (keyof typeof SHOWN)[]).map((k) => <Toggle key={k} title={SHOWN[k]} sub={SHOW_HINT[k]} value={ticket.show[k]} onChange={(on) => setTicket({ show: { ...ticket.show, [k]: on } })} />)}
          <Txt v="small" color="muted">The order code, dishes, quantities, options and notes on a dish always print.</Txt>
        </View>
        <Segments label="Options (size, extras)" value={ticket.modifiers} options={[{ id: 'normal', label: 'Normal' }, { id: 'bold', label: 'Bold' }, { id: 'boxed', label: 'In a box' }]} onChange={(modifiers) => setTicket({ modifiers })} />
        <Toggle title="Add up identical dishes" sub="Two lines of the same dish become one line with quantity 2, only when the options and notes are the same. Recommended: on." value={ticket.combine} onChange={(combine) => setTicket({ combine })} />
        <Segments label="Order of dishes" value={ticket.itemOrder} options={[{ id: 'ordered', label: 'As ordered' }, { id: 'category', label: 'By menu category' }]} onChange={(itemOrder) => setTicket({ itemOrder })} />
        <Segments label="Copies" value={ticket.copies} options={COPIES.map((id) => ({ id, label: String(id) }))} onChange={(copies) => setTicket({ copies })} />
        <Field label="Line at the top (optional)" value={ticket.header} maxLength={LINE_MAX} onChangeText={(header) => setTicket({ header })} />
        <Field label="Line at the bottom (optional)" value={ticket.footer} maxLength={LINE_MAX} onChangeText={(footer) => setTicket({ footer })} />
        <Button kind="outline" icon="print-outline" title="See and print a sample ticket" busy={printing} onPress={() => void sample()} />
        <Row icon="print-outline" title="Set up printers" sub="Save your printer, then tickets can print by themselves." onPress={() => router.push('/r/printers')} />
      </Part>
    </Screen>
  );
}
