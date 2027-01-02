/** What a printer prints, and the test: the same for a new printer and a saved one. */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import * as Print from 'expo-print';
import { Note, Segments } from '@/components/menu/parts';
import { CopyRow, Steps } from '@/components/money/parts';
import { Button, Card, Field, Toggle, Txt, useFeedback } from '@/components/ui';
import { api, API_BASE } from '@/lib/api';
import { useSecret } from '@/lib/app-lock';
import { saidBy } from '@/lib/menu';
import { DOTS, NAME_MAX, PAPER, stateOf, type Draft, type Kind, type Printer } from '@/lib/printers';
import { pagePoints } from '@/lib/receipts';
import { space } from '@/lib/theme';
import { TestTicket, type Drawn } from './ticket';
import { printerSend, thisPhone } from './use';

export function PrinterFields({ kind, draft, set, others, branches }: { kind: Kind; draft: Draft; set: (p: Partial<Draft>) => void; /** The other printers of this branch. */ others: Printer[]; /** Only for a new one. */ branches?: { id: string; name: string }[] }) {
  return (
    <Card style={{ gap: space.lg }}>
      {branches && branches.length > 1 && <Segments label="Branch" value={draft.branchId} options={branches.map((b) => ({ id: b.id, label: b.name }))} onChange={(branchId) => set({ branchId })} />}
      <Field label="Name" placeholder="Kitchen, Counter, Bar..." value={draft.name} maxLength={NAME_MAX} onChangeText={(name) => set({ name })} />
      <Segments label="Paper" value={draft.paper} options={(kind === 'SYSTEM' ? ['58', '80', 'A4'] as const : ['58', '80'] as const).map((id) => ({ id, label: PAPER[id] }))} onChange={(paper) => set({ paper })} />
      <View>
        <Txt v="small">It prints</Txt>
        <Toggle title="Kitchen tickets (KOT)" value={draft.kitchen} onChange={(kitchen) => set({ kitchen, ...(kitchen ? {} : { autoPrint: 'off', kitchenDefault: false }) })} />
        {draft.kitchen && others.some((p) => p.kitchen) && <Toggle title="First choice for kitchen tickets" sub="Another printer of this branch prints them too." value={draft.kitchenDefault} onChange={(kitchenDefault) => set({ kitchenDefault })} />}
        <Toggle title="Bills" value={draft.bill} onChange={(bill) => set({ bill, ...(bill ? {} : { billDefault: false }) })} />
        {draft.bill && others.some((p) => p.bill) && <Toggle title="First choice for bills" sub="Another printer of this branch prints them too." value={draft.billDefault} onChange={(billDefault) => set({ billDefault })} />}
        {!draft.kitchen && !draft.bill && <Txt v="small" color="danger" accessibilityLiveRegion="polite">Choose what it prints: kitchen tickets, bills or both.</Txt>}
      </View>
      <Segments label="Copies" value={draft.copies} options={[1, 2, 3].map((id) => ({ id, label: String(id) }))} onChange={(copies) => set({ copies })} />
      {/* The print window of a phone asks each time, and only the kitchen screen in a browser prints by itself. */}
      {draft.kitchen && kind !== 'SYSTEM' && (
        <>
          <Segments label="Print kitchen tickets by itself" value={draft.autoPrint} options={[{ id: 'off', label: 'Off' }, { id: 'new', label: 'New orders' }, { id: 'accept', label: 'Accepted orders' }]} onChange={(autoPrint) => set({ autoPrint })} />
          <Txt v="small" color="muted">{kind === 'NETWORK' ? 'Works while the kitchen screen is open in a browser on any device. Recommended: accepted orders.' : 'Works while the kitchen screen is open on the device of this printer. Recommended: accepted orders.'}</Txt>
        </>
      )}
    </Card>
  );
}

const HELP: Record<'NETWORK' | 'SYSTEM', string[]> = {
  NETWORK: ['The printer is on, has paper and its cover is closed.', 'It is on the internet: other devices on the same network open web pages.', 'The address in the printer is exactly the one shown here.'],
  SYSTEM: ['The right printer was chosen in the print window.', 'The paper size in the print window is the size of your roll or sheet.'],
};

/** The address holds the key of the printer: shown once, never kept. */
function Address({ token }: { token: string }) {
  useSecret('printer-address');
  return (
    <Card style={{ gap: space.md }}>
      <Txt v="heading">Point the printer here</Txt>
      <CopyRow label="Address of this printer" value={`${API_BASE}/api/print/${token}`} />
      <Note>Shown only now. Treat it like a password: whoever has it can read the tickets of this printer.</Note>
      <Txt>Open the settings page of the printer: type its IP address, printed on its self-test page, in a browser on the same network. Then:</Txt>
      <Steps items={['Star: open CloudPRNT, turn it on, paste the address as Server URL, set polling to 5 seconds, save and restart the printer.', 'Epson: open Web Config, Server Direct Print, turn it on, paste the address as URL 1, set the interval to 5 seconds and save.']} />
    </Card>
  );
}

export function PrinterTest({ printer: p, token, reload, onDone }: { printer: Printer; token: string | null; reload: () => Promise<void>; onDone: () => void }) {
  const { toast } = useFeedback();
  const ticket = useRef<Drawn>(null);
  const [state, setState] = useState<'ready' | 'printing' | 'ask' | 'no'>('ready');
  const [error, setError] = useState<string | null>(null);
  const network = p.kind === 'NETWORK';
  const waiting = network && !p.lastSeenAt;
  // Often now: the first call of a network printer shows up here.
  useEffect(() => { const t = setInterval(() => void reload(), 4000); return () => clearInterval(t); }, [reload]);

  async function print() {
    setState('printing');
    setError(null);
    try {
      if (network) {
        const png = await ticket.current!.png();
        const { answering } = await api<{ answering: boolean }>(`/api/app/admin/printers/${p.id}/test`, { method: 'POST', json: { png } });
        if (!answering) setError('The printer does not answer now. The test waits for it for 30 minutes.');
      } else {
        const { html } = await api<{ html: string }>(`/api/app/admin/printers/${p.id}/test`);
        await Print.printAsync({ html, ...pagePoints(html) });
      }
      setState('ask');
    } catch (e) { setError(saidBy(e)); setState('no'); }
  }
  async function answer(ok: boolean) {
    try {
      await printerSend(`/${p.id}/result`, 'POST', { ok, test: true, ...(ok ? {} : { problem: 'The test did not print' }) });
      if (ok) { toast(`${p.name} is ready.`); onDone(); return; }
      setState('no');
    } catch (e) { setError(saidBy(e)); }
    void reload();
  }
  const now = stateOf(p, thisPhone(), Date.now());
  return (
    <>
      {token && <Address token={token} />}
      <Card style={{ gap: space.md }}>
        <Txt v="heading">Print a test</Txt>
        {network && (waiting
          ? <Txt v="strong" accessibilityLiveRegion="polite">Waiting for the printer to call. This can take a minute after you save its settings.</Txt>
          : <Txt v="strong" color={now.tone === 'danger' ? 'danger' : 'success'} accessibilityLiveRegion="polite">{`Found: ${p.hardware?.maker ?? ''} printer ${p.hardware?.address ?? ''}. ${now.text}.`}</Txt>)}
        {waiting && !token && <Note>The address was shown once. If you did not enter it in the printer, go back and choose New address.</Note>}
        {network && !waiting && p.paper !== 'A4' && <TestTicket ref={ticket} name={p.name} width={DOTS[p.paper]} />}
        {state === 'ask' ? (
          <>
            <Txt v="strong" accessibilityLiveRegion="polite">Did the test come out complete, up to “end of ticket”?</Txt>
            <Button kind="success" icon="checkmark" title="Yes, it is ready" onPress={() => void answer(true)} />
            <Button kind="outline" title="No" onPress={() => void answer(false)} />
          </>
        ) : !waiting && <Button icon="print-outline" title={state === 'no' ? 'Print the test again' : 'Print a test'} busy={state === 'printing'} onPress={() => void print()} />}
        {error ? <Txt color="danger" accessibilityLiveRegion="polite">{error}</Txt> : null}
        {state === 'no' && (
          <View style={{ gap: space.sm }}>
            <Txt v="strong">Check this, then print the test again:</Txt>
            <Steps items={HELP[network ? 'NETWORK' : 'SYSTEM']} />
          </View>
        )}
      </Card>
      {state !== 'ask' && <Button kind="plain" title={waiting ? 'Finish later' : 'Close without testing'} onPress={onDone} />}
    </>
  );
}
