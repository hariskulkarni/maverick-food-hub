'use client';
import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ExternalLink, Loader2, Printer, Save, Volume2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { OrderCard } from '@/app/kitchen/order-card';
import { reportApiError } from '@/lib/api-error';
import { audioContext, playTone } from '@/lib/audio-cues';
import { renderKotHtml, type KotTicket } from '@/lib/kot-ticket';
import { printTicketHtml } from '@/lib/print-ticket';
import { cn } from '@/lib/utils';
import {
  COLUMN_CHOICES, COPIES, ITEM_ORDERS, LINE_MAX, MINUTES_MAX, MODIFIER_STYLES, PAPERS, REPEATS, SCREEN_TEXT_SIZES,
  THEMES, TICKET_TEXT_SIZES, TONES, VOLUME_MIN, kitchenSettingsProblem,
  type KitchenSettings, type ScreenSettings, type TicketSettings, type Tone,
} from '@/lib/kitchen-settings';

const TONE_LABEL: Record<Tone, string> = { classic: 'Standard', bell: 'Bell', chime: 'Chime', beep: 'Double beep', alarm: 'Alarm' };
const THEME_LABEL = { light: 'Light', dark: 'Dark', device: 'Same as the device' };
const PAPER_LABEL = { '58': '58 mm roll', '80': '80 mm roll', A4: 'A4 sheet' };
const SIZE_LABEL = { S: 'Small', M: 'Medium', L: 'Large', XL: 'Extra large' };
const MODIFIER_LABEL = { normal: 'Normal', bold: 'Bold', boxed: 'In a box' };
const ORDER_LABEL = { ordered: 'As ordered', category: 'By menu category' };
const SHOW_LABEL: Record<keyof TicketSettings['show'], string> = {
  restaurant: 'Restaurant name',
  branch: 'Branch name',
  orderType: 'Order type (delivery, pickup, dine-in)',
  table: 'Table',
  placedAt: 'Time the order was placed',
  promisedTime: 'Promised time (scheduled orders)',
  customerName: 'Customer name',
  customerPhone: 'Customer phone',
  payment: 'How it is paid (never the amount)',
  orderNotes: 'Order notes',
};

const SAMPLE_NOW = Date.parse('2026-01-15T14:00:00Z');
const minutesAgo = (m: number) => new Date(SAMPLE_NOW - m * 60_000);
const BIRYANI = { name: 'Chicken Biryani', quantity: 1, selectedVariantName: 'Full', modifiersSummary: 'Extra raita, No onion', notes: 'Nut allergy' };
const sampleTicket = (restaurantName: string): KotTicket => ({
  code: 'SAMPLE-1',
  status: 'ACCEPTED',
  placedAt: minutesAgo(4),
  restaurantName,
  branchName: 'Your branch',
  fulfillmentType: 'DINE_IN',
  tableName: '4',
  scheduledFor: minutesAgo(-30),
  customerName: 'Customer name',
  customerPhone: 'Customer phone',
  payment: 'Paid online',
  customerNotes: 'Please pack the gravy separately.',
  items: [
    { ...BIRYANI, category: { name: 'Mains', sortOrder: 2 } },
    { name: 'Paneer Tikka', quantity: 2, category: { name: 'Starters', sortOrder: 1 } },
    { ...BIRYANI, category: { name: 'Mains', sortOrder: 2 } },
    { name: 'Family Combo', quantity: 1, parts: [{ name: 'Butter Naan', quantity: 4 }, { name: 'Lassi', quantity: 2 }] },
  ],
});
const sampleOrder = (status: string, minutes: number) => ({
  status,
  code: status === 'RECEIVED' ? 'SAMPLE-1' : 'SAMPLE-2',
  placedAt: minutesAgo(minutes),
  acceptedAt: status === 'RECEIVED' ? null : minutesAgo(minutes),
  fulfillmentType: 'DELIVERY',
  customer: { name: 'Customer name' },
  items: [{ id: '1', ...BIRYANI }, { id: '2', name: 'Paneer Tikka', quantity: 2 }],
});

async function testTone(tone: Tone, volume: number) {
  await audioContext()?.resume().catch(() => {});
  if (!playTone(tone, volume)) toast.error('This browser did not play the sound. Check that the tab is not muted.');
}

export function KitchenSettingsForm({ restaurantId, restaurantName, initial }: {
  restaurantId: string; restaurantName: string; initial: KitchenSettings;
}) {
  const router = useRouter();
  const [cfg, setCfg] = useState(initial);
  const [saving, setSaving] = useState(false);
  const { sounds, screen, ticket } = cfg;
  const setSounds = (p: Partial<KitchenSettings['sounds']>) => setCfg((c) => ({ ...c, sounds: { ...c.sounds, ...p } }));
  const setScreen = (p: Partial<ScreenSettings>) => setCfg((c) => ({ ...c, screen: { ...c.screen, ...p } }));
  const setTicket = (p: Partial<TicketSettings>) => setCfg((c) => ({ ...c, ticket: { ...c.ticket, ...p } }));

  const [deviceDark, setDeviceDark] = useState(false);
  useEffect(() => setDeviceDark(window.matchMedia('(prefers-color-scheme: dark)').matches), []);
  const dark = screen.theme === 'dark' || (screen.theme === 'device' && deviceDark);

  async function save() {
    const problem = kitchenSettingsProblem(cfg);
    if (problem) { toast.error(problem); return; }
    setSaving(true);
    try {
      const r = await fetch('/api/admin/storefront/kitchen', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ restaurantId, settings: cfg }),
      });
      if (!r.ok) { await reportApiError(r, 'Could not save'); return; }
      setCfg((await r.json()).settings);
      toast.success('Saved. Open kitchen screens change within 15 seconds.');
      router.refresh();
    } catch {
      toast.error('Could not save. Check your internet connection and try again.');
    } finally { setSaving(false); }
  }

  const eventSound = (key: 'cancelled' | 'riderArrived', label: string, hint: string) => (
    <div className="space-y-3 border-t pt-4">
      <SwitchRow label={label} hint={hint} on={sounds[key].on} onChange={(on) => setSounds({ [key]: { ...sounds[key], on } })} />
      {sounds[key].on && (
        <Choices label="Sound" options={TONES} text={(t) => TONE_LABEL[t]} value={sounds[key].tone}
          onChange={(tone) => { setSounds({ [key]: { ...sounds[key], tone } }); void testTone(tone, sounds.volume); }} />
      )}
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <div className="space-y-6">
        <Section title="Sounds" hint="Played on the kitchen screen. Tap a sound to hear it.">
          <div className="space-y-1.5">
            <label htmlFor="kitchen-volume" className="flex justify-between text-sm font-medium"><span>Volume</span><span>{sounds.volume}%</span></label>
            <input id="kitchen-volume" type="range" min={VOLUME_MIN} max={100} step={5} value={sounds.volume}
              onChange={(e) => setSounds({ volume: Number(e.target.value) })} className="h-11 w-full accent-primary" />
            <Hint>Turn up the volume of the tablet or computer too: this can only go as loud as the device is set.</Hint>
          </div>
          <div className="space-y-3 border-t pt-4">
            <SwitchRow label="New order" hint="If you turn this off, a new order makes no sound on the kitchen screen." on={sounds.newOrder.on}
              onChange={(on) => setSounds({ newOrder: { ...sounds.newOrder, on } })} />
            {sounds.newOrder.on && (
              <>
                <Choices label="Sound" options={TONES} text={(t) => TONE_LABEL[t]} value={sounds.newOrder.tone}
                  onChange={(tone) => { setSounds({ newOrder: { ...sounds.newOrder, tone } }); void testTone(tone, sounds.volume); }} />
                <Choices label="Repeat" options={REPEATS} text={(r) => (r === 'once' ? 'Play once' : `Every ${r} seconds`)} value={sounds.newOrder.repeat}
                  onChange={(repeat) => setSounds({ newOrder: { ...sounds.newOrder, repeat } })}
                  hint="It repeats until the order is accepted on that screen or someone taps Acknowledge. Recommended: every 5 seconds." />
                <Button type="button" variant="outline" onClick={() => testTone(sounds.newOrder.tone, sounds.volume)}><Volume2 className="size-4" /> Test sound</Button>
              </>
            )}
          </div>
          {eventSound('cancelled', 'Order cancelled', 'Plays once and shows a message when an order on the board is cancelled. Recommended: on, with a different sound from new orders.')}
          {eventSound('riderArrived', 'Rider has arrived', 'Plays once and shows a message when the rider taps "reached restaurant". Recommended: on.')}
        </Section>

        <Section title="Kitchen screen" hint="How orders look on the kitchen screen.">
          <Choices label="Text size" options={SCREEN_TEXT_SIZES} text={(s) => SIZE_LABEL[s]} value={screen.textSize} onChange={(textSize) => setScreen({ textSize })} />
          <Choices label="Colours" options={THEMES} text={(t) => THEME_LABEL[t]} value={screen.theme} onChange={(theme) => setScreen({ theme })} />
          <Choices label="Orders in a row" options={COLUMN_CHOICES} text={(c) => (c === 'auto' ? 'Automatic' : String(c))} value={screen.columns} onChange={(columns) => setScreen({ columns })}
            hint="Automatic keeps New, Accepted, Preparing and Ready in columns. A number puts them one below the other with that many orders in a row; small screens show fewer." />
          <SwitchRow label="Flash new orders" hint="A slow flash until the order is accepted. Recommended: on." on={screen.flashNew} onChange={(flashNew) => setScreen({ flashNew })} />
          <SwitchRow label="Choose when orders turn yellow and red" on={screen.ageColours} onChange={(ageColours) => setScreen({ ageColours })}
            hint="When off, a new order turns red after 5 minutes and an accepted one after 25. Recommended: on, yellow at 10 and red at 15." />
          {screen.ageColours && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Minutes label="Yellow after (minutes)" value={screen.yellowMin} onChange={(yellowMin) => setScreen({ yellowMin })} />
              <Minutes label="Red after (minutes)" value={screen.redMin} onChange={(redMin) => setScreen({ redMin })} />
              {screen.redMin <= screen.yellowMin && <p role="alert" className="text-sm text-destructive sm:col-span-2">The red time must be longer than the yellow time.</p>}
            </div>
          )}
          <SwitchRow label="Show the customer's name" on={screen.showCustomer} onChange={(showCustomer) => setScreen({ showCustomer })} />
          <SwitchRow label="Keep the screen awake" hint="Stops the tablet from going to sleep while the kitchen screen is open. Recommended: on, with the tablet plugged in." on={screen.keepAwake} onChange={(keepAwake) => setScreen({ keepAwake })} />
        </Section>

        <Section title="Kitchen ticket (KOT)" hint="How the printed ticket looks. Choose the same paper in your printer's own settings.">
          <Choices label="Paper" options={PAPERS} text={(p) => PAPER_LABEL[p]} value={ticket.paper} onChange={(paper) => setTicket({ paper })} />
          <Choices label="Text size" options={TICKET_TEXT_SIZES} text={(s) => SIZE_LABEL[s]} value={ticket.textSize} onChange={(textSize) => setTicket({ textSize })} />
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">Show on the ticket</legend>
            {(Object.keys(SHOW_LABEL) as (keyof TicketSettings['show'])[]).map((k) => (
              <SwitchRow key={k} label={SHOW_LABEL[k]} on={ticket.show[k]} onChange={(on) => setTicket({ show: { ...ticket.show, [k]: on } })}
                hint={k === 'orderNotes' ? 'Customers often write allergies here. Recommended: on.' : k === 'customerPhone' ? 'Recommended: off. The kitchen does not need it, and tickets get left lying around.' : undefined} />
            ))}
            <Hint>The order number, dishes, quantities, options and notes on a dish always print.</Hint>
          </fieldset>
          <Choices label="Options (size, extras)" options={MODIFIER_STYLES} text={(m) => MODIFIER_LABEL[m]} value={ticket.modifiers} onChange={(modifiers) => setTicket({ modifiers })} />
          <SwitchRow label="Add up identical dishes" hint="Two lines of the same dish become one line with quantity 2, only when the options and notes are the same. Recommended: on." on={ticket.combine} onChange={(combine) => setTicket({ combine })} />
          <Choices label="Order of dishes" options={ITEM_ORDERS} text={(o) => ORDER_LABEL[o]} value={ticket.itemOrder} onChange={(itemOrder) => setTicket({ itemOrder })} />
          <Choices label="Copies" options={COPIES} text={String} value={ticket.copies} onChange={(copies) => setTicket({ copies })} hint="Each copy is numbered and starts on a new page." />
          <TextLine label="Line at the top (optional)" value={ticket.header} onChange={(header) => setTicket({ header })} />
          <TextLine label="Line at the bottom (optional)" value={ticket.footer} onChange={(footer) => setTicket({ footer })} />
          <div className="rounded-lg border bg-muted/40 p-3 text-sm">
            <p className="font-medium">Print tickets automatically</p>
            <p className="mt-1 text-muted-foreground">
              Turn this on at the kitchen screen itself, with <strong>Auto-print here</strong>, on the one device next to your printer. It starts off.
              Recommended: accepted orders. The browser still asks before each print, unless your computer runs Chrome in kiosk printing mode.
            </p>
            <Link href="/kitchen" target="_blank" className="mt-2 inline-flex min-h-[44px] items-center gap-1.5 font-medium text-primary hover:underline">Open the kitchen screen <ExternalLink className="size-4" /></Link>
          </div>
        </Section>
      </div>

      <div className="space-y-6 lg:sticky lg:top-20 lg:self-start">
        <Section title="Preview" hint="Sample orders with the settings on this page.">
          <div className={dark ? 'dark' : undefined}>
            <div className="space-y-3 overflow-x-auto rounded-lg border bg-background p-3 text-foreground" aria-label="Kitchen screen preview" role="group">
              <OrderCard order={sampleOrder('RECEIVED', 1)} now={SAMPLE_NOW} screen={screen} isNew><Button size="sm" type="button" tabIndex={-1} className="pointer-events-none">Accept order</Button></OrderCard>
              <OrderCard order={sampleOrder('PREPARING', screen.ageColours ? screen.yellowMin : 26)} now={SAMPLE_NOW} screen={screen} isNew={false}><Button size="sm" type="button" tabIndex={-1} className="pointer-events-none">Food ready</Button></OrderCard>
            </div>
          </div>
          <iframe title="Ticket preview" sandbox="" srcDoc={renderKotHtml(sampleTicket(restaurantName), ticket, { print: false })} className="h-[28rem] w-full rounded-lg border bg-white" />
          <Button type="button" variant="outline" onClick={() => printTicketHtml(renderKotHtml(sampleTicket(restaurantName), ticket))}><Printer className="size-4" /> Test print</Button>
        </Section>
      </div>

      <div className="sticky bottom-0 z-20 -mx-4 border-t bg-background/95 px-4 py-3 sm:mx-0 sm:px-0 lg:col-span-2">
        <Button type="button" size="lg" onClick={save} disabled={saving} className="w-full sm:w-auto">
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Save kitchen settings
        </Button>
      </div>
    </div>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

function Section({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <Card className="rounded-xl"><CardContent className="space-y-5 p-4 sm:p-5">
      <div><h2 className="font-semibold">{title}</h2><Hint>{hint}</Hint></div>
      {children}
    </CardContent></Card>
  );
}

function SwitchRow({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <label htmlFor={id} className="block cursor-pointer text-sm font-medium">{label}</label>
        {hint && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} checked={on} onCheckedChange={onChange} aria-describedby={hint ? `${id}-hint` : undefined} />
    </div>
  );
}

function Choices<T extends string | number>({ label, hint, options, text, value, onChange }: {
  label: string; hint?: string; options: readonly T[]; text: (o: T) => string; value: T; onChange: (o: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o} className={cn(
            'inline-flex min-h-[44px] cursor-pointer items-center rounded-lg border px-3.5 text-sm font-medium focus-within:ring-2 focus-within:ring-ring',
            o === value ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-accent',
          )}>
            {/* onClick as well: tapping the chosen sound plays it again. */}
            <input type="radio" name={name} checked={o === value} onChange={() => onChange(o)} onClick={() => { if (o === value) onChange(o); }} className="sr-only" />
            {text(o)}
          </label>
        ))}
      </div>
      {hint && <Hint>{hint}</Hint>}
    </fieldset>
  );
}

function Minutes({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">{label}</label>
      <Input id={id} type="number" inputMode="numeric" min={1} max={MINUTES_MAX} value={value || ''} onChange={(e) => onChange(Math.round(Number(e.target.value)))} />
    </div>
  );
}

function TextLine({ label, value, onChange }: { label: string; value: string; onChange: (s: string) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">{label}</label>
      <Input id={id} maxLength={LINE_MAX} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
