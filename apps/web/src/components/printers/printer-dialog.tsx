'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, ChevronLeft, Copy, Loader2, Printer as PrinterIcon, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { callFor } from '@/components/phone-orders/api';
import { Note } from '@/components/phone-orders/parts';
import { Choices, Hint, SwitchRow } from '@/components/settings-controls';
import { COPIES, PAPERS } from '@/lib/kitchen-settings';
import { browserOf, pickPrinter, printOn, report, sameHardware, thisDevice, thisDeviceName, thisSystem } from '@/lib/printer-client';
import { AUTO_PRINT, NAME_MAX, PRINTER_KINDS, networkState, type Hardware, type PrinterKind, type PrinterRow } from '@/lib/printers';
import { testTicketHtml } from '@/lib/test-ticket';
import { HELP, KIND, addFirst, cannot } from './kinds';

export type Step = 'kind' | 'connect' | 'details' | 'test';
export interface Opened { step: Step; printer?: PrinterRow; token?: string; /** Change the details, then close. */ edit?: boolean }
type Draft = Pick<PrinterRow, 'branchId' | 'name' | 'paper' | 'kitchen' | 'bill' | 'kitchenDefault' | 'billDefault' | 'copies' | 'autoPrint'>;

const PAPER_LABEL = { '58': '58 mm roll', '80': '80 mm roll', A4: 'A4 sheet' };
const AUTO_LABEL = { off: 'Off', new: 'New orders', accept: 'Accepted orders' };
const BAUDS = [9600, 19200, 38400, 57600, 115200];
const TITLE: Record<Step, string> = { kind: 'Which printer do you have?', connect: 'Connect it', details: 'What should it print?', test: 'Print a test' };
const NO_STORAGE = 'This browser does not let the page remember this device. Turn off private browsing, or allow site data.';

const connection = (h: Hardware | null) => ({ deviceId: thisDevice(), deviceName: thisDeviceName(), hardware: h ?? undefined });

export function PrinterDialog({ opened, restaurantId, branches, printers, onChanged, onClose }: {
  opened: Opened; restaurantId: string; branches: { id: string; name: string }[]; printers: PrinterRow[];
  onChanged: () => Promise<void>; onClose: () => void;
}) {
  const api = callFor(restaurantId);
  const [step, setStep] = useState(opened.step);
  const [saved, setSaved] = useState(opened.printer ?? null);
  // The list is read again while this is open, so a network printer's first call shows up here.
  const printer = (saved && printers.find((p) => p.id === saved.id)) ?? saved;
  const [token, setToken] = useState(opened.token ?? null);
  const [kind, setKind] = useState<PrinterKind | null>(opened.printer?.kind ?? null);
  const [hardware, setHardware] = useState<Hardware | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(() => opened.printer ?? {
    branchId: branches[0]!.id, name: '', paper: '80', kitchen: true, bill: false, kitchenDefault: false, billDefault: false, copies: 1, autoPrint: 'off',
  });
  const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false; else heading.current?.focus();
    setError(null);
  }, [step]);

  const others = printers.filter((p) => p.branchId === draft.branchId && p.id !== printer?.id);
  const fresh = !opened.printer;

  /** Runs one action; what it returns or throws is shown as the problem. */
  async function run(work: () => Promise<string | void>) {
    setBusy(true); setError(null);
    try { setError((await work()) || null); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const find = (baudRate: number | null) => run(async () => {
    const found = await pickPrinter(kind as 'USB' | 'SERIAL');
    if (!found) return 'No printer was chosen. If the list was empty, check that the printer is on and connected, then try again.';
    // Tickets must never go to the wrong one of two printers that look alike.
    const twin = printers.find((p) => p.id !== printer?.id && p.kind === kind && p.deviceId === thisDevice() && sameHardware(p.hardware, found));
    if (twin) return `This looks the same as “${twin.name}”, which is already saved on this device. If it is a second printer of the same model, connect one of them another way.`;
    setHardware(baudRate && !found.bluetooth ? { ...found, baudRate } : found);
  });

  const connect = () => run(async () => {
    if (!thisDevice()) return NO_STORAGE;
    if (fresh) {
      if (!draft.name && hardware?.label) set({ name: hardware.label.slice(0, NAME_MAX) });
      setStep('details');
      return;
    }
    const r = await api<{ printer: PrinterRow }>(`/api/admin/printers/${printer!.id}`, { method: 'PATCH', body: connection(hardware) });
    if (!r.ok) return r.error;
    setSaved(r.data.printer);
    await onChanged();
    setStep('test');
  });

  const save = () => run(async () => {
    const { branchId, name, paper, kitchen, bill, kitchenDefault, billDefault, copies, autoPrint } = draft;
    const fields = { name, paper, kitchen, bill, kitchenDefault, billDefault, copies, autoPrint };
    const r = printer
      ? await api<{ printer: PrinterRow; token?: string }>(`/api/admin/printers/${printer.id}`, { method: 'PATCH', body: fields })
      : await api<{ printer: PrinterRow; token?: string }>('/api/admin/printers', { body: { ...fields, branchId, kind, ...(kind === 'NETWORK' ? {} : connection(hardware)) } });
    if (!r.ok) return r.error;
    setSaved(r.data.printer);
    if (r.data.token) setToken(r.data.token);
    await onChanged();
    if (opened.edit) { toast.success('Saved.'); onClose(); } else setStep('test');
  });

  const order: Step[] = kind === 'NETWORK' ? ['kind', 'details', 'test'] : ['kind', 'connect', 'details', 'test'];
  const back = fresh && !printer ? order[order.indexOf(step) - 1] : undefined;
  const title = opened.edit ? `Edit ${printer!.name}` : step === 'test' && kind === 'NETWORK' && !printer?.lastSeenAt ? 'Point the printer here' : TITLE[step];

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="md:max-w-xl [&>button:last-child]:right-1 [&>button:last-child]:top-1 [&>button:last-child]:grid [&>button:last-child]:size-11 [&>button:last-child]:place-items-center">
        <div className="space-y-1 pr-10">
          {fresh && <p className="text-xs font-medium text-muted-foreground">Step {order.indexOf(step) + 1} of {order.length}</p>}
          <DialogTitle ref={heading} tabIndex={-1} className="text-lg font-semibold outline-none">{title}</DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">{kind && step !== 'kind' ? KIND[kind].title : 'A web page cannot search your Wi-Fi for printers, so start with the kind you have.'}</DialogDescription>
        </div>

        {step === 'kind' && (
          <ul className="space-y-2">
            {PRINTER_KINDS.map((k) => {
              const { icon: Icon, title: name, what } = KIND[k];
              const no = cannot(k);
              return (
                <li key={k}>
                  <button
                    type="button" disabled={!!no}
                    onClick={() => { setKind(k); setHardware(null); set({ paper: k === 'SYSTEM' ? 'A4' : '80' }); setStep(k === 'NETWORK' ? 'details' : 'connect'); }}
                    className="flex min-h-14 w-full items-start gap-3 rounded-xl border bg-card px-4 py-3 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:bg-muted/50"
                  >
                    <Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
                    <span className="min-w-0"><b className="block">{name}</b><span className="block text-sm text-muted-foreground">{no ?? what}</span></span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {step === 'connect' && kind === 'SYSTEM' && (
          <div className="space-y-3 text-sm">
            <p>{addFirst()}</p>
            <p className="text-muted-foreground">Flavrly cannot see which printers this device knows. It opens the print window of {browserOf(navigator.userAgent)}, and you choose the printer there.</p>
          </div>
        )}
        {step === 'connect' && (kind === 'USB' || kind === 'SERIAL') && <Finder kind={kind} hardware={hardware} busy={busy} onFind={find} />}

        {step === 'details' && (
          <div className="space-y-5">
            {fresh && !printer && branches.length > 1 && (
              <Labelled label="Branch">{(id) => (
                <select id={id} value={draft.branchId} onChange={(e) => set({ branchId: e.target.value })} className="h-11 w-full rounded-md border bg-background px-3 text-sm">
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              )}</Labelled>
            )}
            <Labelled label="Name">{(id) => <Input id={id} value={draft.name} maxLength={NAME_MAX} placeholder="Kitchen, Counter, Bar…" onChange={(e) => set({ name: e.target.value })} className="h-11" />}</Labelled>
            <Choices label="Paper" options={PAPERS.filter((p) => p !== 'A4' || kind === 'SYSTEM')} text={(p) => PAPER_LABEL[p]} value={draft.paper} onChange={(paper) => set({ paper })} />
            <fieldset className="space-y-3">
              <legend className="mb-2 text-sm font-medium">It prints</legend>
              <SwitchRow label="Kitchen tickets (KOT)" on={draft.kitchen} onChange={(kitchen) => set({ kitchen, ...(kitchen ? {} : { autoPrint: 'off' }) })} />
              {draft.kitchen && others.some((p) => p.kitchen) && (
                <SwitchRow label="First choice for kitchen tickets" hint="Another printer of this branch prints them too. The KOT button uses the first choice." on={draft.kitchenDefault} onChange={(kitchenDefault) => set({ kitchenDefault })} />
              )}
              <SwitchRow label="Bills" on={draft.bill} onChange={(bill) => set({ bill })} />
              {draft.bill && others.some((p) => p.bill) && (
                <SwitchRow label="First choice for bills" hint="Another printer of this branch prints them too. The Invoice button uses the first choice." on={draft.billDefault} onChange={(billDefault) => set({ billDefault })} />
              )}
            </fieldset>
            <Choices label="Copies" options={COPIES} text={String} value={draft.copies as (typeof COPIES)[number]} onChange={(copies) => set({ copies })} />
            {draft.kitchen && (
              <Choices
                label="Print kitchen tickets by itself" options={AUTO_PRINT} text={(a) => AUTO_LABEL[a]} value={draft.autoPrint} onChange={(autoPrint) => set({ autoPrint })}
                hint={`Works while the kitchen screen is open${kind === 'NETWORK' ? ' on any device' : ' on the device this printer is connected to'}.${kind === 'SYSTEM' ? ' The print window still asks each time.' : ''} Recommended: accepted orders.`}
              />
            )}
          </div>
        )}

        {step === 'test' && printer && <TestStep printer={printer} token={token} onDone={onClose} onChanged={onChanged} />}

        {error && <Note tone="bad" role="alert">{error}</Note>}

        {(step === 'connect' || step === 'details') && (
          <div className="flex flex-wrap justify-between gap-2">
            {back ? <Button type="button" variant="ghost" className="h-11" onClick={() => setStep(back)}><ChevronLeft aria-hidden /> Back</Button> : <span />}
            {step === 'connect' && <Button type="button" className="h-11" disabled={busy || (kind !== 'SYSTEM' && !hardware)} onClick={connect}>Continue</Button>}
            {step === 'details' && (
              <Button type="button" className="h-11" disabled={busy || !draft.name.trim() || (!draft.kitchen && !draft.bill)} onClick={save}>
                {busy && <Loader2 className="animate-spin" aria-hidden />} {opened.edit ? 'Save' : 'Save and test'}
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Labelled({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div><label htmlFor={id} className="mb-1 block text-sm font-medium">{label}</label>{children(id)}</div>;
}

function Finder({ kind, hardware, busy, onFind }: { kind: 'USB' | 'SERIAL'; hardware: Hardware | null; busy: boolean; onFind: (baud: number | null) => void }) {
  const [baud, setBaud] = useState(BAUDS[0]!);
  const usb = kind === 'USB';
  return (
    <div className="space-y-4 text-sm">
      <ol className="list-decimal space-y-1 pl-5">
        <li>{usb ? 'Plug the printer into this device and turn it on.' : 'Pair the Bluetooth printer in the settings of this device, or plug in its serial cable, and turn it on.'}</li>
        <li>Tap <b>Find printer</b>. {browserOf(navigator.userAgent)} lists what is connected.</li>
        <li>Choose your printer in that list and tap Connect.</li>
      </ol>
      {usb && thisSystem() === 'Windows' && <Note>If the printer already works in Windows, Windows keeps it for itself. Go back and choose “AirPrint or a printer this device knows”.</Note>}
      {!usb && (
        <Labelled label="Speed (serial cable only)">{(id) => (
          <>
            <select id={id} value={baud} onChange={(e) => setBaud(Number(e.target.value))} className="h-11 w-full rounded-md border bg-background px-3 text-sm">
              {BAUDS.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
            <Hint>Printed on the printer’s self-test page as “baud rate”. Choose it before you tap Find printer. Bluetooth does not use it.</Hint>
          </>
        )}</Labelled>
      )}
      <Button type="button" variant={hardware ? 'outline' : 'default'} className="h-11" disabled={busy} onClick={() => onFind(usb ? null : baud)}><Search aria-hidden /> {hardware ? 'Choose another' : 'Find printer'}</Button>
      <p role="status" className={hardware ? 'flex items-center gap-2 font-medium' : 'sr-only'}>
        {hardware && <><CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden /> Found: {hardware.label ?? (hardware.bluetooth ? 'Bluetooth printer' : usb ? 'USB printer' : 'Printer on a cable')}</>}
      </p>
    </div>
  );
}

function TestStep({ printer, token, onDone, onChanged }: { printer: PrinterRow; token: string | null; onDone: () => void; onChanged: () => Promise<void> }) {
  const [state, setState] = useState<'ready' | 'printing' | 'ask' | 'no'>('ready');
  const [error, setError] = useState<string | null>(null);
  const network = printer.kind === 'NETWORK';
  const waiting = network && !printer.lastSeenAt;

  async function print() {
    setState('printing'); setError(null);
    try {
      await printOn(printer, { title: 'Test', html: (self) => testTicketHtml(printer, self) });
      setState('ask');
    } catch (e) {
      setError((e as Error).message);
      setState('no');
      await report(printer, false, { test: true, problem: (e as Error).message.slice(0, 200) });
      void onChanged();
    }
  }
  async function answer(ok: boolean) {
    await report(printer, ok, { test: true, ...(ok ? {} : { problem: 'The test did not print' }) });
    void onChanged();
    if (ok) { toast.success(`${printer.name} is ready.`); onDone(); } else setState('no');
  }

  return (
    <div className="space-y-4 text-sm">
      {token && <Address url={`${window.location.origin}/api/print/${token}`} />}
      {network && (
        <p role="status" className="flex items-center gap-2 font-medium">
          {waiting
            ? <><Loader2 className="size-5 shrink-0 animate-spin" aria-hidden /> Waiting for the printer to call. This can take a minute after you save its settings.</>
            : <><CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden /> <span>Found: {printer.hardware?.maker} printer{printer.hardware?.address ? ` ${printer.hardware.address}` : ''}. {networkState(printer, Date.now()).text}.</span></>}
        </p>
      )}
      {waiting && !token && <Note>The address was shown once. If you did not enter it in the printer, close this and choose <b>New address</b>.</Note>}
      {!waiting && state !== 'ask' && (
        <Button type="button" className="h-11" disabled={state === 'printing'} onClick={print}>
          {state === 'printing' ? <Loader2 className="animate-spin" aria-hidden /> : <PrinterIcon aria-hidden />} {state === 'no' ? 'Print the test again' : 'Print a test'}
        </Button>
      )}
      {state === 'ask' && (
        <div className="space-y-3" role="group" aria-labelledby="printer-came-out">
          <p id="printer-came-out" role="status" className="font-medium">Did the test come out complete, up to “end of ticket”?</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" className="h-11" onClick={() => answer(true)}>Yes, it is ready</Button>
            <Button type="button" variant="outline" className="h-11" onClick={() => answer(false)}>No</Button>
          </div>
        </div>
      )}
      {error && <Note tone="bad" role="alert">{error}</Note>}
      {state === 'no' && (
        <div>
          <p className="font-medium">Check this, then print the test again:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">{HELP[printer.kind].map((h) => <li key={h}>{h}</li>)}</ul>
        </div>
      )}
      {(state === 'ready' || state === 'no') && <Button type="button" variant="ghost" className="h-11" onClick={onDone}>{waiting ? 'Finish later' : 'Close without testing'}</Button>}
    </div>
  );
}

function Address({ url }: { url: string }) {
  const copy = () => navigator.clipboard.writeText(url).then(() => toast.success('Address copied.'), () => toast.error('Could not copy. Select the address and copy it.'));
  return (
    <div className="space-y-3">
      <Labelled label="Address of this printer">{(id) => (
        <div className="flex gap-2">
          <Input id={id} data-bug-mask readOnly value={url} onFocus={(e) => e.target.select()} className="h-11 min-w-0 font-mono text-xs" />
          <Button type="button" variant="outline" className="h-11 shrink-0" onClick={copy}><Copy aria-hidden /> Copy</Button>
        </div>
      )}</Labelled>
      <Note>Shown only now. Treat it like a password: whoever has it can read this printer’s tickets.</Note>
      <p>Open the printer’s own settings page: type its IP address, printed on its self-test page, in a browser on the same network. Then:</p>
      <ul className="list-disc space-y-1 pl-5">
        <li><b>Star:</b> open CloudPRNT, turn it on, paste the address as Server URL, set polling to 5 seconds, save and restart the printer.</li>
        <li><b>Epson:</b> open Web Config, Server Direct Print, turn it on, paste the address as URL 1, set the interval to 5 seconds and save.</li>
      </ul>
    </div>
  );
}
