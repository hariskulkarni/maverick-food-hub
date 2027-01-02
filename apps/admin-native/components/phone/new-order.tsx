/** Taking a phone order in four steps: customer, pickup or delivery, dishes, read back. The server prices and checks everything. */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Card, IconButton, Row, Screen, Txt, useFeedback } from '@/components/ui';
import { Note, Pick, useUnsaved } from '@/components/menu/parts';
import { ApiError } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import type { LatLng } from '@/lib/map-core';
import { exact } from '@/lib/orders';
import {
  addLine, addressText, EMPTY_ENTRY, fromPastLines, furthestStep, isStarted, mobileDigits, orderInput, setQuantity, STEP_LABEL, STEPS, toAddress, unfinished,
  type Draft, type Entry, type NewLine, type PastLine, type PhoneRow, type Place, type SavedAddress, type Step,
} from '@/lib/phone-order';
import { space, useTheme } from '@/lib/theme';
import { CallerStep } from './caller-step';
import { ConfirmStep } from './confirm-step';
import { ItemsStep, OrderSheet } from './items-step';
import { PinMap, type Chosen } from './pin-map';
import { PlaceStep } from './place-step';
import { dropDraft, phoneSend, said, useCaller, useDraft, usePhoneMenu, useQuote, type Taking } from './use';

/** Guntur, as on the website, until a pin or a saved address says more. */
const TOWN: LatLng = { lat: 16.3067, lng: 80.4365 };

export function NewOrder({ place, assistant, root }: { place: Place; assistant: boolean; root: Taking['root'] }) {
  const { c } = useTheme();
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const { draft, change, missing, setMissing, restart } = useDraft(place, assistant);
  const patch = (p: Partial<Draft>) => change((d) => ({ ...d, ...p }));
  const menuLoad = usePhoneMenu(place.id, draft);
  const look = useCaller(place.id, draft.phone);
  const quote = useQuote(place.id, draft);
  const [sheet, setSheet] = useState(false);
  const [map, setMap] = useState(false);
  const [adding, setAdding] = useState(!draft.addressId && !!draft.address);
  const [entry, setEntry] = useState<Entry>(() => (draft.address ? { ...EMPTY_ENTRY, ...draft.address, line2: draft.address.line2 ?? '', city: draft.address.city ?? '', state: draft.address.state ?? '', postalCode: draft.address.postalCode ?? '', label: draft.address.label ?? 'Home', pin: { lat: draft.address.lat, lng: draft.address.lng } } : EMPTY_ENTRY));
  const [pinArea, setPinArea] = useState<{ postalCode: string; city: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** The unpaid order this number already has. */
  const [second, setSecond] = useState<PhoneRow | null>(null);
  // The tick belongs to exactly what was read out: any change takes it away.
  const readOut = JSON.stringify([{ ...orderInput(draft), expiresInMin: 0 }, quote.quote?.total]);
  const [agreed, setAgreed] = useState<string | null>(null);
  const confirmed = agreed === readOut;
  const step = draft.step;
  const at = STEPS.indexOf(step);
  const branch = place.branches.find((b) => b.id === draft.branchId);

  // The name we know, unless staff typed one.
  const filled = useRef('');
  const caller = look.caller;
  useEffect(() => {
    if (!caller) return;
    const name = caller.name ?? '', before = filled.current;
    change((d) => (d.edit || (d.callerName && d.callerName !== before) ? d : { ...d, callerName: name }));
    filled.current = name;
  }, [caller, change]);

  const go = (to: Step) => { setProblem(null); setSecond(null); setSheet(false); patch({ step: to }); };
  const leave = useUnsaved(false, saving ? () => {} : map ? () => setMap(false) : at > 0 ? () => go(STEPS[at - 1]!) : null);
  const open = (r: PhoneRow) => router.push({ pathname: `${root}/[id]`, params: { id: r.id, r: place.id } } as never);

  function changePhone(phone: string) {
    // Another number is another person: never keep the address of the one before.
    if (mobileDigits(draft.phone) !== mobileDigits(phone)) { setEntry(EMPTY_ENTRY); setPinArea(null); setAdding(false); }
    change((d) => (mobileDigits(d.phone) === mobileDigits(phone) ? { ...d, phone } : { ...d, phone, addressId: null, address: null, addressLine: '' }));
  }
  const takeSaved = (a: SavedAddress, to: Step = step) => { setAdding(false); patch({ fulfillmentType: 'DELIVERY', addressId: a.id, address: null, addressLine: a.line, step: to }); };
  function write(next: Entry) {
    setEntry(next);
    const a = toAddress(next);
    patch({ addressId: null, address: a, addressLine: a ? addressText(a) : '' });
  }
  function pinned(x: Chosen) {
    setMap(false);
    setPinArea({ postalCode: x.postalCode, city: x.city });
    write({ ...entry, pin: x.pin, line1: x.line1 || entry.line1, city: x.city || entry.city, state: x.state || entry.state, postalCode: x.postalCode || entry.postalCode });
  }
  const add = (l: NewLine) => { haptic.done(); change((d) => ({ ...d, lines: addLine(d.lines, l) })); };
  const quantity = (key: string, n: number) => change((d) => ({ ...d, lines: setQuantity(d.lines, key, n) }));
  async function sameAgain(items: PastLine[]) {
    if (draft.lines.length && (await ask({ title: 'Replace the dishes in this order?', yes: 'Replace them', danger: true })) === null) return;
    const past = fromPastLines(items, menuLoad.data ?? null);
    patch({ lines: past.lines, step: 'place' });
    setMissing(past.missing);
  }
  async function changeBranch(branchId: string) {
    if (branchId === draft.branchId) return;
    if (draft.lines.length && (await ask({ title: 'Change the branch?', body: 'Each branch has its own menu. The dishes in this order are cleared.', yes: 'Change and clear the dishes', danger: true })) === null) return;
    patch({ branchId, lines: [] });
  }
  async function startAgain() {
    const yes = await ask(draft.edit
      ? { title: `Stop changing ${draft.edit.code}?`, body: 'It stays as it was.', yes: 'Stop changing', no: 'Go on' }
      : { title: 'Clear this order and start again?', yes: 'Clear it', no: 'Keep it', danger: true });
    if (yes === null) return;
    if (draft.edit) { dropDraft(); leave(() => router.back()); return; }
    setEntry(EMPTY_ENTRY); setPinArea(null); setAdding(false); setProblem(null); setSecond(null);
    restart();
  }

  async function next(allowSecond = false) {
    if (saving) return;
    const reach = furthestStep(draft);
    if (STEPS.indexOf(reach) < at) return go(reach);
    const why = unfinished(draft, quote, confirmed);
    setProblem(why);
    setSecond(null);
    if (why) return haptic.refused();
    if (step !== 'confirm') return go(STEPS[at + 1]!);
    setSaving(true);
    try {
      const r = await phoneSend<{ phoneOrder: PhoneRow }>(place.id, draft.edit ? `/${draft.edit.id}` : '', { ...orderInput(draft), ...(allowSecond ? { allowSecond } : {}) }, { method: draft.edit ? 'PUT' : 'POST' });
      dropDraft();
      toast(`${r.phoneOrder.code} is saved`);
      leave(() => router.replace({ pathname: `${root}/[id]`, params: { id: r.phoneOrder.id, r: place.id } } as never));
    } catch (e) {
      haptic.refused();
      const body = e instanceof ApiError ? (e.body as { phoneOrder?: PhoneRow } | undefined) : undefined;
      setSecond(body?.phoneOrder ?? null);
      // The request id makes a second press the same order, never another one.
      setProblem(e instanceof ApiError && e.offline ? 'The connection dropped, so the order may already be saved. It is safe to press the button again.' : said(e));
      setSaving(false);
    }
  }

  if (map) {
    const near = entry.pin ?? caller?.addresses.flatMap((a) => (a.lat != null && a.lng != null ? [{ lat: a.lat, lng: a.lng }] : []))[0];
    return <PinMap start={near ?? TOWN} known={!!entry.pin} onDone={pinned} />;
  }

  const title = draft.edit ? `Change ${draft.edit.code}` : 'New phone order';
  const sub = assistant ? [place.name, branch?.name].filter(Boolean).join(', ') : undefined;
  if (!draft.branchId) {
    return (
      <Screen back title={title} sub={sub}>
        <Txt v="heading">Which branch is the order for?</Txt>
        <Card>{place.branches.map((b) => <Row key={b.id} raw icon="business-outline" title={b.name} sub={b.city} onPress={() => patch({ branchId: b.id })} />)}</Card>
      </Screen>
    );
  }

  const count = draft.lines.reduce((n, l) => n + l.quantity, 0);
  const total = quote.quote && !quote.error ? exact(quote.quote.total) : null;
  const head = (
    <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
      <View accessible accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: STEPS.length, now: at + 1 }} accessibilityLabel={`Step ${at + 1} of ${STEPS.length}: ${STEP_LABEL[step]}`} style={{ gap: 6 }}>
        <Txt v="small" color="muted">{`Step ${at + 1} of ${STEPS.length}: ${STEP_LABEL[step]}`}</Txt>
        <View style={{ flexDirection: 'row', gap: 6 }}>{STEPS.map((s, i) => <View key={s} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= at ? c.primary : c.border }} />)}</View>
      </View>
      {missing.length > 0 && (
        <Card tone="warning">
          <Txt v="strong">Not available now, so not added. Tell the customer.</Txt>
          <Txt translate="no">{missing.join(', ')}</Txt>
          <Button small kind="outline" title="OK" onPress={() => setMissing([])} style={{ minHeight: 48 }} />
        </Card>
      )}
    </View>
  );
  const footer = (
    <>
      {problem ? <Txt v="small" color="danger" accessibilityLiveRegion="assertive">{problem}</Txt> : null}
      {second && (
        <>
          <Txt v="small" translate="no">{`${second.code}, ${exact(second.total)}: ${second.itemsSummary}`}</Txt>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button kind="soft" title={`Open ${second.code}`} onPress={() => open(second)} style={{ flex: 1 }} />
            <Button kind="outline" title="Save as a second order" disabled={saving} onPress={() => void next(true)} style={{ flex: 1 }} />
          </View>
        </>
      )}
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {count > 0 && <Button kind="outline" icon="receipt-outline" title={total ? `${count}: ${total}` : String(count)} onPress={() => setSheet(true)} />}
        <Button title={step !== 'confirm' ? 'Continue' : draft.edit ? 'Save and send the new link' : 'Save and send the link'} icon={step === 'confirm' ? 'send' : undefined} busy={saving} onPress={() => void next()} style={{ flex: 1 }} />
      </View>
    </>
  );
  const order = (
    <OrderSheet open={sheet} onClose={() => setSheet(false)} lines={draft.lines} notes={draft.notes} quote={quote} onQuantity={quantity}
      onNote={(key, notes) => change((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, notes } : l)) }))} onNotes={(notes) => patch({ notes })} />
  );
  if (step === 'items') return <ItemsStep title={title} sub={sub} head={head} footer={footer} load={menuLoad} lines={draft.lines} onAdd={add} onQuantity={quantity}>{order}</ItemsStep>;

  return (
    <Screen key={step} back title={title} sub={sub} top={head} footer={footer}
      right={isStarted(draft) ? <IconButton icon="trash-outline" label={draft.edit ? 'Stop changing' : 'Start again'} onPress={() => void startAgain()} /> : undefined}>
      {step === 'caller' && (
        <>
          {place.branches.length > 1 && <Pick label="Branch" value={draft.branchId} disabled={!!draft.edit} options={place.branches.map((b) => ({ id: b.id, label: b.name, raw: true }))} onChange={(v) => void changeBranch(v)} />}
          <CallerStep draft={draft} look={look} onPhone={changePhone} onName={(callerName) => patch({ callerName })} onAddress={(a) => takeSaved(a, 'place')} onSameAgain={(x) => void sameAgain(x)} onOpen={open} />
        </>
      )}
      {step === 'place' && (
        <PlaceStep draft={draft} menu={menuLoad.data} saved={caller?.addresses ?? []} quote={quote} entry={entry} pinArea={pinArea} adding={adding}
          onAdding={() => { setAdding(true); write(entry); }} onEntry={(x) => write({ ...entry, ...x })} onMap={() => setMap(true)}
          onType={(fulfillmentType) => patch({ fulfillmentType })} onSaved={(a) => takeSaved(a)}
          onWhen={(scheduledFor) => patch({ scheduledFor, expiresInMin: scheduledFor ? draft.expiresInMin : Math.min(draft.expiresInMin, 60) })} />
      )}
      {step === 'confirm' && (
        <ConfirmStep draft={draft} quote={quote} branchName={assistant ? [place.name, place.branches.length > 1 && branch?.name].filter(Boolean).join(', ') : branch?.name ?? place.name} confirmed={confirmed}
          onConfirmed={(v) => { setAgreed(v ? readOut : null); setProblem(null); }} onExpiry={(expiresInMin) => patch({ expiresInMin })} />
      )}
      {menuLoad.error && !menuLoad.data && step !== 'confirm' ? <Note>{`The menu did not load. ${menuLoad.error.message}`}</Note> : null}
      {order}
    </Screen>
  );
}
