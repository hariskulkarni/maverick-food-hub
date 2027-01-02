/** The printer screens that the restaurant's and the assistant's routes share: the list, a new printer, one printer. */
import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Note, useUnsaved } from '@/components/menu/parts';
import { useSure } from '@/components/money/parts';
import { useNow } from '@/components/orders';
import { Badge, Button, Card, Empty, Row, Screen, Txt, useFeedback } from '@/components/ui';
import { dayClock } from '@/lib/format';
import { saidBy } from '@/lib/menu';
import { canSave, JOB, KIND, newDraft, PAPER, stateOf, usableHere, type Draft, type Kind, type Printer } from '@/lib/printers';
import { space } from '@/lib/theme';
import { PrinterFields, PrinterTest } from './parts';
import { printerSend, thisPhone, thisPhoneIs, usePrinters } from './use';

const fields = ({ branchId: _b, ...d }: Draft) => ({ ...d, name: d.name.trim() });
const ICON = { USB: 'hardware-chip-outline', SERIAL: 'bluetooth-outline', NETWORK: 'wifi-outline', SYSTEM: 'print-outline' } as const;

function Marks({ p }: { p: Printer }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      <Badge text={KIND[p.kind].short} />
      <Badge text={PAPER[p.paper]} />
      {p.kitchen && <Badge text={p.kitchenDefault ? 'Kitchen tickets, first choice' : 'Kitchen tickets'} />}
      {p.bill && <Badge text={p.billDefault ? 'Bills, first choice' : 'Bills'} />}
      {p.copies > 1 && <Badge text={`${p.copies} copies`} />}
      {p.autoPrint !== 'off' && <Badge tone="primary" text={p.autoPrint === 'new' ? 'Prints new orders by itself' : 'Prints accepted orders by itself'} />}
    </View>
  );
}
const NoPlace = () => <Empty icon="storefront-outline" title="No restaurant is open for you" body="Go back and choose another one." />;

export function PrintersScreen() {
  const router = useRouter();
  const { place, assistant, root, load, list } = usePrinters();
  const now = useNow(30_000);
  const go = (path: string, params: Record<string, string> = {}) => router.push({ pathname: `${root}/${path}`, params: { ...params, r: place!.id } } as never);
  return (
    <Screen back title="Printers" sub={assistant ? place?.name : undefined} load={load} footer={list?.branches.length ? <Button icon="add" title="Add a printer" onPress={() => go('new')} /> : undefined}>
      {!place ? <NoPlace /> : list && (!list.branches.length ? <Empty icon="storefront-outline" title="There is no branch yet" body="Printers belong to a branch. Add a branch first." />
        : !list.printers.length ? <Empty icon="print-outline" title="There is no printer yet" body="Save the printer of your kitchen or counter once. Tickets then print on it, and can print by themselves." />
        : list.branches.map((b) => {
          const rows = list.printers.filter((p) => p.branchId === b.id);
          return rows.length > 0 && (
            <View key={b.id} style={{ gap: space.md }}>
              <Txt v="heading" accessibilityRole="header" translate="no">{b.name}</Txt>
              {rows.map((p) => {
                const state = stateOf(p, thisPhone(), now);
                return (
                  <Card key={p.id} label={`${p.name}, ${state.text}`} onPress={() => go('[id]', { id: p.id })}>
                    <Txt v="strong" translate="no">{p.name}</Txt>
                    <Badge text={state.text} tone={state.tone} icon={ICON[p.kind]} />
                    <Marks p={p} />
                  </Card>
                );
              })}
            </View>
          );
        }))}
    </Screen>
  );
}

/** Saves the printer, then shows its address (network) and the test. */
export function NewPrinterScreen() {
  const router = useRouter();
  const { place, assistant, load, list, reload } = usePrinters();
  const [kind, setKind] = useState<Kind | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState<{ printer: Printer; token: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leave = useUnsaved(!!draft?.name.trim() && !saved);
  const choose = (k: Kind) => { setKind(k); setDraft(newDraft(k, list!.branches[0]!.id)); };
  const save = async () => {
    if (!draft || !kind || !place) return;
    setBusy(true);
    setError(null);
    try {
      const r = await printerSend<{ printer: Printer; token?: string }>('', 'POST', { ...fields(draft), restaurantId: place.id, branchId: draft.branchId, kind, ...(kind === 'NETWORK' ? {} : thisPhoneIs()) });
      setSaved({ printer: r.printer, token: r.token ?? null });
    } catch (e) { setError(saidBy(e)); }
    // After a lost answer the list shows whether it was saved.
    await reload();
    setBusy(false);
  };
  const printer = saved && (list?.printers.find((p) => p.id === saved.printer.id) ?? saved.printer);
  return (
    <Screen back title="New printer" sub={assistant ? place?.name : undefined} load={load}
      footer={draft && !saved ? <>{error ? <Txt v="small" color="danger" accessibilityLiveRegion="polite">{error}</Txt> : null}<Button title="Save and test" busy={busy} disabled={!canSave(draft)} onPress={() => void save()} /></> : undefined}>
      {!place || !list?.branches.length ? <NoPlace /> : printer ? <PrinterTest printer={printer} token={saved.token} reload={reload} onDone={() => leave(() => router.back())} />
        : !draft || !kind ? (
          <>
            <Card>
              <Txt v="heading">Which printer do you have?</Txt>
              <Row icon={ICON.NETWORK} title={KIND.NETWORK.title} sub="On Wi-Fi or a network cable, with Star CloudPRNT or Epson Server Direct Print. Every phone, tablet and computer can print on it." onPress={() => choose('NETWORK')} />
              <Row icon={ICON.SYSTEM} title={KIND.SYSTEM.title} sub="On the same Wi-Fi. You choose the printer in the print window each time." onPress={() => choose('SYSTEM')} />
            </Card>
            <Note tone="info">Receipt printers on a USB cable or with Bluetooth are added on the computer or tablet they are connected to, in its browser. They then show here too.</Note>
          </>
        ) : (
          <>
            {kind === 'SYSTEM' && <Note tone="info">Turn the printer on and connect it to the same Wi-Fi. Check that a print service is on in the phone settings, under Connected devices, Printing.</Note>}
            <PrinterFields kind={kind} draft={draft} set={(p) => setDraft({ ...draft, ...p })} others={list.printers.filter((p) => p.branchId === draft.branchId)} branches={list.branches} />
          </>
        )}
    </Screen>
  );
}

export function PrinterScreen() {
  const router = useRouter();
  const sure = useSure();
  const { toast, ask } = useFeedback();
  const { place, assistant, load, list, printer: p, reload } = usePrinters();
  const now = useNow(30_000);
  const [edit, setEdit] = useState<Draft | null>(null);
  const [testing, setTesting] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const dirty = !!edit && !!p && (Object.keys(edit) as (keyof Draft)[]).some((k) => edit[k] !== p[k]);
  const leave = useUnsaved(dirty, testing ? () => { setTesting(false); setToken(null); } : null);

  async function run(name: string, work: () => Promise<string | void>) {
    setBusy(name);
    try { const said = await work(); if (said) toast(said); } catch (e) { toast(saidBy(e), 'danger'); }
    await reload();
    setBusy(null);
  }
  const start = (): Draft => ({ branchId: p!.branchId, name: p!.name, paper: p!.paper, kitchen: p!.kitchen, bill: p!.bill, kitchenDefault: p!.kitchenDefault, billDefault: p!.billDefault, copies: p!.copies, autoPrint: p!.autoPrint });
  const save = () => run('save', async () => { await printerSend(`/${p!.id}`, 'PATCH', fields(edit!)); setEdit(null); return 'Saved.'; });
  const moveHere = () => run('here', async () => { await printerSend(`/${p!.id}`, 'PATCH', thisPhoneIs()); setTesting(true); });
  const newAddress = async () => {
    if ((await sure('Confirm a new printer address', { title: `New address for ${p!.name}?`, body: 'The old address stops working at once. Nothing prints until the new one is in the printer.', yes: 'Make a new address', no: 'Keep the old one', danger: true })) === null) return;
    await run('address', async () => { setToken((await printerSend<{ token: string }>(`/${p!.id}/address`, 'POST', {})).token); setTesting(true); });
  };
  const remove = async () => {
    if ((await ask({ title: `Remove ${p!.name}?`, body: 'Tickets waiting for it are deleted. You can add it again later.', yes: 'Remove the printer', no: 'Keep it', danger: true })) === null) return;
    setBusy('remove');
    try { await printerSend(`/${p!.id}`, 'DELETE'); toast(`${p!.name} was removed.`); leave(() => router.back()); } catch (e) { toast(saidBy(e), 'danger'); await reload(); }
    setBusy(null);
  };
  if (!p) return <Screen back title="Printer" load={load}>{!place ? <NoPlace /> : list && <Empty icon="print-outline" title="This printer was removed" />}</Screen>;
  const state = stateOf(p, thisPhone(), now);
  const here = usableHere(p, thisPhone());
  return (
    <Screen back title={p.name} sub={assistant ? place?.name : undefined} load={load}
      footer={edit ? <><Button title="Save" busy={busy === 'save'} disabled={!dirty || !canSave(edit)} onPress={() => void save()} /><Button kind="plain" title="Do not change" disabled={!!busy} onPress={() => setEdit(null)} /></> : undefined}>
      {testing ? <PrinterTest printer={p} token={token} reload={reload} onDone={() => { setTesting(false); setToken(null); }} />
        : edit ? <PrinterFields kind={p.kind} draft={edit} set={(x) => setEdit({ ...edit, ...x })} others={list!.printers.filter((x) => x.branchId === p.branchId && x.id !== p.id)} />
        : (
          <>
            <Card>
              <Badge text={state.text} tone={state.tone} icon={ICON[p.kind]} />
              <Marks p={p} />
              <Txt v="small" color="muted">{p.lastTestAt ? (p.lastTestOk ? `Last test: good, ${dayClock(p.lastTestAt)}` : `Last test: failed, ${dayClock(p.lastTestAt)}`) : 'Not tested yet.'}</Txt>
              {p.kind !== 'SYSTEM' && p.lastSeenAt && <Txt v="small" color="muted">{p.kind === 'NETWORK' ? `Last seen: ${dayClock(p.lastSeenAt)}` : `Last printed: ${dayClock(p.lastSeenAt)}`}</Txt>}
              {p.lastJob && <Txt v="small" color="muted">{`Last ticket: ${p.lastJob.title}, ${JOB[p.lastJob.status]}`}</Txt>}
            </Card>
            {here && <Button icon="print-outline" title="Print a test" disabled={!!busy} onPress={() => setTesting(true)} />}
            {p.kind === 'SYSTEM' && !here && <Button icon="phone-portrait-outline" title="Use on this phone" busy={busy === 'here'} disabled={!!busy} onPress={() => void moveHere()} />}
            {(p.kind === 'USB' || p.kind === 'SERIAL') && <Note tone="info">This printer is tested and connected again on the device it belongs to, in its browser.</Note>}
            <Button kind="outline" icon="create-outline" title="Change what it prints" disabled={!!busy} onPress={() => setEdit(start())} />
            {p.kind === 'NETWORK' && <Button kind="outline" icon="key-outline" title="New address" busy={busy === 'address'} disabled={!!busy} onPress={() => void newAddress()} />}
            <Button kind="plain" icon="trash-outline" title="Remove the printer" busy={busy === 'remove'} disabled={!!busy} onPress={() => void remove()} />
          </>
        )}
    </Screen>
  );
}
