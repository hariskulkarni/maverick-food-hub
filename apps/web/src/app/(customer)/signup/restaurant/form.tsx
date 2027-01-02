'use client';
/**
 * Restaurant onboarding wizard.
 *
 * Five steps:
 *   1. Account   — owner name, email, password
 *   2. Identity  — restaurant name, cuisine, tagline, description, logo, cover
 *   3. Location  — first branch address, lat/lng, FSSAI licence, operating hours
 *   4. Menu      — three starter items with photos (≥ 1 to enable submit)
 *   5. Submit    — review, commission, partner terms
 *
 * State is persisted to localStorage so the user can resume. Each step shows
 * worked examples and inline errors; after approval the owner signs in and
 * lands in the guided setup at /admin/onboarding.
 */
import imageLoader from '@/lib/image-loader';
import { Children, cloneElement, isValidElement, useEffect, useId, useMemo, useRef, useState } from 'react';
import { DecoyField } from '../decoy-field';
import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SearchBox } from '@/components/map/search-box';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { brand } from '@/lib/brand';
import { ImageUploader } from '@/components/image-uploader';
import { toast } from 'sonner';
import { reportApiError } from '@/lib/api-error';
import {
  User, ChefHat, MapPin, Utensils, CheckCircle2,
  ChevronRight, ChevronLeft, Sparkles, ExternalLink, Plus, Trash2, Lock, Mail
} from 'lucide-react';
import { validateEmail, validateFssai, validateIndianPhone, validatePinCode, validateIndiaLatLng } from '@/lib/onboarding/validators';
import { FssaiValidity } from '@/components/fssai-validity';
import { fssaiBlocker } from '@/server/food-license';
import { DEFAULT_COMMISSION_PCT, DEFAULT_PAYMENT_FEE_PCT, GST_ON_FEE_PCT } from '@/lib/platform-fees';
import { PARTNER_TERMS_VERSION } from '@/lib/partner-terms';
import { markOf } from '@/lib/veg-mark';
import { VegChoice, sureAboutVeg } from '@/components/veg-choice';

interface MenuItem { name: string; description: string; price: number; /** null: not chosen. */ isVeg: boolean | null; imageUrl: string }
interface Hours { dayOfWeek: number; openMin: number; closeMin: number; closed: boolean }

const STORAGE_KEY = 'foodhub:onboarding:v2';
/** Image-only upload for people who have no account yet. */
const SIGNUP_UPLOAD_URL = '/api/signup/upload';
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const DEFAULT_HOURS: Hours[] = Array.from({ length: 7 }, (_, i) => ({ dayOfWeek: i, openMin: 11 * 60, closeMin: 23 * 60, closed: false }));

const STEPS = [
  { key: 'account',  title: 'Account',      icon: User,     description: 'Create your owner login.' },
  { key: 'identity', title: 'Identity',     icon: ChefHat,  description: 'Tell customers about your kitchen.' },
  { key: 'location', title: 'Location',     icon: MapPin,   description: 'Address, FSSAI licence and opening hours.' },
  { key: 'menu',     title: 'First menu',   icon: Utensils, description: 'Add a few star dishes with photos.' },
  { key: 'review',   title: 'Submit',       icon: Sparkles, description: 'Send your application for approval.' }
] as const;

type FormData = {
  ownerName: string; ownerEmail: string; ownerPassword: string;
  restaurantName: string; cuisine: string; tagline: string; description: string;
  contactEmail: string; contactPhone: string;
  logoUrl: string; coverImageUrl: string;
  branchName: string; line1: string; city: string; state: string; postalCode: string;
  latitude: number | null; longitude: number | null;
  fssaiLicenseNumber: string; fssaiExpiresOn: string; fssaiCheckedOn: string;
  hours: Hours[];
  menuItems: MenuItem[];
};

const INITIAL: FormData = {
  ownerName: '', ownerEmail: '', ownerPassword: '',
  restaurantName: '', cuisine: '', tagline: '', description: '',
  contactEmail: '', contactPhone: '',
  logoUrl: '', coverImageUrl: '',
  branchName: '', line1: '', city: '', state: '', postalCode: '',
  latitude: null, longitude: null,
  fssaiLicenseNumber: '', fssaiExpiresOn: '', fssaiCheckedOn: '',
  hours: DEFAULT_HOURS,
  menuItems: [
    { name: '', description: '', price: 0, isVeg: null, imageUrl: '' }
  ]
};

function minutesToTime(m: number) { return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }
function timeToMinutes(s: string) { const [h, m] = s.split(':').map(Number); return (h || 0) * 60 + (m || 0); }

export function RestaurantSignupForm() {
  const [step, setStep] = useState(0);
  const [data, setData] = useState<FormData>(INITIAL);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState<{ email: string } | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  // Not saved with the draft: acceptance must be a fresh, deliberate tick.
  const [accepted, setAccepted] = useState(false);
  const decoy = useRef<HTMLInputElement>(null);

  // Hydrate from localStorage on first mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const stored = JSON.parse(raw);
        setData({ ...INITIAL, ...stored.data });
        if (typeof stored.step === 'number') setStep(stored.step);
      }
    } catch {}
  }, []);

  // Persist on every change. Don't store password.
  useEffect(() => {
    try {
      const { ownerPassword, ...safe } = data;
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ step, data: safe }));
    } catch {}
  }, [step, data]);

  function update<K extends keyof FormData>(k: K, v: FormData[K]) { setData((p) => ({ ...p, [k]: v })); }

  // ─── per-step validation (field → plain-language message) ───
  const errors = useMemo(() => stepErrors(step, data), [step, data]);
  const canProceed = Object.keys(errors).length === 0;

  function next() {
    if (!canProceed) {
      setShowErrors(true);
      toast.error(Object.values(errors)[0]);
      return;
    }
    if (step === 3 && !sureAboutVeg(data.menuItems)) return;
    setShowErrors(false);
    setStep((s) => s + 1);
  }

  async function submit() {
    // A restored draft can land here without the password or the newer FSSAI fields.
    const bad = STEPS.findIndex((_, i) => Object.keys(stepErrors(i, data)).length > 0);
    if (bad >= 0) {
      setStep(bad);
      setShowErrors(true);
      toast.error(Object.values(stepErrors(bad, data))[0]);
      return;
    }
    if (!accepted) return toast.error('Please read and accept the partner terms.');
    setBusy(true);
    try {
      const payload = {
        ...data,
        faxNumber: decoy.current?.value,
        fssaiLicenseNumber: data.fssaiLicenseNumber.replace(/\s+/g, ''),
        acceptPartnerTerms: true,
        partnerTermsVersion: PARTNER_TERMS_VERSION,
        menuItems: data.menuItems.filter((m) => m.name.trim() && m.price > 0).map((m) => ({ ...m, isVeg: markOf(m.isVeg, m.name) }))
      };
      const r = await fetch('/api/signup/restaurant', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!r.ok) { await reportApiError(r, 'Application not sent'); return; }
      setSubmitted({ email: data.ownerEmail });
      try { localStorage.removeItem(STORAGE_KEY); } catch {}
    } catch (e) {
      toast.error((e as Error).message || 'Submission failed');
    } finally {
      setBusy(false);
    }
  }

  if (submitted) return <SuccessScreen email={submitted.email} onEdit={() => { setSubmitted(null); setStep(0); }} />;

  return (
    <Card className="overflow-hidden">
      <CardContent className="p-0">
        <ProgressHeader step={step} setStep={(s) => s <= step && setStep(s)} />

        <div className="p-6 md:p-8 reveal" key={step}>
          {step === 0 && <StepAccount data={data} update={update} errors={showErrors ? errors : {}} />}
          {step === 1 && <StepIdentity data={data} update={update} errors={showErrors ? errors : {}} />}
          {step === 2 && <StepLocation data={data} update={update} errors={showErrors ? errors : {}} />}
          {step === 3 && <StepMenu data={data} update={update} errors={showErrors ? errors : {}} />}
          {step === 4 && <StepReview data={data} accepted={accepted} setAccepted={setAccepted} />}
        </div>

        <DecoyField ref={decoy} />
        <div className="border-t bg-muted/20 p-4 flex items-center justify-between gap-2">
          <Button
            variant="outline"
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            disabled={step === 0 || busy}
          >
            <ChevronLeft className="size-4" /> Back
          </Button>
          {step < STEPS.length - 1 ? (
            <Button onClick={next} className="tap-press">
              Continue <ChevronRight className="size-4" />
            </Button>
          ) : (
            <Button onClick={submit} disabled={busy || !accepted} size="lg" className="tap-press">
              {busy ? 'Submitting…' : <><Sparkles className="size-4" /> Submit for approval</>}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// ─── progress header ────────────────────────────────────────────────────────
function ProgressHeader({ step, setStep }: { step: number; setStep: (s: number) => void }) {
  const pct = ((step + 1) / STEPS.length) * 100;
  return (
    <div className="border-b bg-gradient-to-br from-primary/5 via-card to-card p-4 md:p-5">
      <div className="flex items-center gap-2 mb-3 overflow-x-auto no-scrollbar">
        {STEPS.map((s, i) => {
          const done = i < step;
          const active = i === step;
          const Icon = s.icon;
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => setStep(i)}
              disabled={i > step}
              className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium transition-all shrink-0 ${
                active ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/30 ring-saffron'
                : done ? 'bg-success/15 text-success hover:bg-success/25'
                : 'bg-muted text-muted-foreground'
              }`}
            >
              {done ? <CheckCircle2 className="size-3.5" /> : <Icon className="size-3.5" />}
              <span className="hidden sm:inline">{s.title}</span>
              <span className="sm:hidden">{i + 1}</span>
            </button>
          );
        })}
      </div>
      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
        <div className="h-full rounded-full bg-gradient-to-r from-primary via-warning to-primary transition-all duration-500" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-3">
        <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Step {step + 1} of {STEPS.length} · about {Math.max(1, (STEPS.length - step - 1) * 2)} min left</div>
        <div className="display text-xl font-semibold">{STEPS[step].title}</div>
        <div className="text-xs text-muted-foreground">{STEPS[step].description}</div>
      </div>
    </div>
  );
}

// ─── Step 1: Account ────────────────────────────────────────────────────────
function StepAccount({ data, update, errors }: { data: FormData; update: <K extends keyof FormData>(k: K, v: FormData[K]) => void; errors: Errors }) {
  return (
    <div className="space-y-4 max-w-xl reveal-stagger">
      <div className="rounded-lg border bg-success/5 border-success/30 p-3 text-xs flex items-start gap-2">
        <Lock className="size-4 text-success mt-0.5 shrink-0" />
        <div><strong>You are creating an owner account.</strong> Sign in with this email at any time to see the status of your application.</div>
      </div>
      <Field label="Your name" required error={errors.ownerName} hint="The owner or person responsible, e.g. Priya Sharma.">
        <Input value={data.ownerName} onChange={(e) => update('ownerName', e.target.value)} placeholder="e.g. Priya Sharma" autoFocus />
      </Field>
      <Field label="Email" required error={errors.ownerEmail} hint="You sign in with this to see the decision on your application.">
        <Input type="email" autoComplete="email" value={data.ownerEmail} onChange={(e) => update('ownerEmail', e.target.value)} placeholder="you@yourrestaurant.com" />
      </Field>
      <Field label="Password (min 12 characters)" required error={errors.ownerPassword} hint="Tip: a short phrase like “masala-dosa-at-7” is strong and easy to remember.">
        <Input type="password" autoComplete="new-password" value={data.ownerPassword} onChange={(e) => update('ownerPassword', e.target.value)} placeholder="Choose a strong password" />
        <PasswordStrength value={data.ownerPassword} />
      </Field>
    </div>
  );
}

function PasswordStrength({ value }: { value: string }) {
  const score = Math.min(4, [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d]/, /.{12,}/].reduce((n, r) => n + (r.test(value) ? 1 : 0), 0));
  const labels = ['Weak', 'Weak', 'Fair', 'Good', 'Strong'];
  const colors = ['bg-destructive', 'bg-destructive', 'bg-warning', 'bg-primary', 'bg-success'];
  if (!value) return null;
  return (
    <div className="mt-1.5 flex items-center gap-2">
      <div className="flex-1 grid grid-cols-4 gap-1">
        {[0,1,2,3].map((i) => (
          <div key={i} className={`h-1 rounded-full ${i < score ? colors[score] : 'bg-muted'}`} />
        ))}
      </div>
      <span className={`text-[10px] font-medium ${score >= 3 ? 'text-success' : score >= 2 ? 'text-warning' : 'text-destructive'}`}>{labels[score]}</span>
    </div>
  );
}

// ─── Step 2: Identity ───────────────────────────────────────────────────────
function StepIdentity({ data, update, errors }: { data: FormData; update: <K extends keyof FormData>(k: K, v: FormData[K]) => void; errors: Errors }) {
  return (
    <div className="space-y-5 reveal-stagger">
      {/* Live preview */}
      <div className="relative overflow-hidden rounded-xl border bg-muted">
        <div className="relative h-32 bg-muted" style={{ height: '8rem' }}>
          {data.coverImageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imageLoader({ src: data.coverImageUrl, width: 1080 })} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ position: 'absolute', inset: 0, height: '100%', width: '100%', objectFit: 'cover' }} />
          ) : (
            <div className="absolute inset-0 grid place-items-center text-muted-foreground/40 text-xs">Cover image preview</div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
          <div className="absolute bottom-3 left-4 right-4 flex items-end gap-3 text-white">
            {data.logoUrl && (
              <div className="size-14 rounded-xl overflow-hidden border-2 border-white shadow-lg shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imageLoader({ src: data.logoUrl, width: 256 })} alt="" className="h-full w-full object-cover" />
              </div>
            )}
            <div>
              <div className="display font-semibold text-xl leading-tight">{data.restaurantName || 'Your restaurant name'}</div>
              {data.tagline && <div className="text-sm opacity-90 line-clamp-1" translate="no">{data.tagline}</div>}
              {data.cuisine && <Badge className="mt-1 bg-white/15 text-white border-white/25 backdrop-blur">{data.cuisine}</Badge>}
            </div>
          </div>
        </div>
        <div className="px-4 py-2 text-[11px] text-muted-foreground">This is what customers will see on your restaurant page.</div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Restaurant name" required error={errors.restaurantName} hint="Exactly as on your signboard, e.g. The Saffron Kitchen." className="md:col-span-2">
          <Input value={data.restaurantName} onChange={(e) => update('restaurantName', e.target.value)} placeholder="The Saffron Kitchen" />
        </Field>
        <Field label="Cuisine" hint="Main style, e.g. North Indian or Café.">
          <Input value={data.cuisine} onChange={(e) => update('cuisine', e.target.value)} placeholder="North Indian, Italian…" />
        </Field>
        <Field label="Tagline" hint="One short line customers remember.">
          <Input value={data.tagline} onChange={(e) => update('tagline', e.target.value)} placeholder="Home-style cooking, delivered fast." />
        </Field>
        <Field label="Description" hint="e.g. “Family-run since 1998 — every gravy made fresh each morning.”" className="md:col-span-2">
          <Textarea value={data.description} onChange={(e) => update('description', e.target.value)} rows={3} placeholder="Tell customers what makes your kitchen special." />
        </Field>
        <Field label="Contact email" error={errors.contactEmail} hint="Where order and payout emails go.">
          <Input type="email" value={data.contactEmail} onChange={(e) => update('contactEmail', e.target.value)} placeholder="orders@saffronkitchen.in" />
        </Field>
        <Field label="Contact phone" required error={errors.contactPhone} hint="We call this about your application; riders and customers call it later. E.g. +91 98765 43210.">
          <Input value={data.contactPhone} onChange={(e) => update('contactPhone', e.target.value)} placeholder="+91…" />
        </Field>
      </div>

      <div className="grid gap-4 md:grid-cols-[180px_1fr]">
        <ImageUploader
          value={data.logoUrl}
          onChange={(url) => update('logoUrl', url ?? '')}
          uploadUrl={SIGNUP_UPLOAD_URL}
          maxMb={5}
          folder="signup/logos"
          aspect="square"
          label="Logo"
          recommended="512×512 px (square) · transparent PNG preferred"
        />
        <ImageUploader
          value={data.coverImageUrl}
          onChange={(url) => update('coverImageUrl', url ?? '')}
          uploadUrl={SIGNUP_UPLOAD_URL}
          maxMb={5}
          folder="signup/covers"
          aspect="wide"
          label="Cover image"
          recommended="1920×1080 px (16:9, landscape) · wide hero shot of your food, restaurant or team"
        />
      </div>
    </div>
  );
}

// ─── Step 3: Location + hours ───────────────────────────────────────────────
function StepLocation({ data, update, errors }: { data: FormData; update: <K extends keyof FormData>(k: K, v: FormData[K]) => void; errors: Errors }) {
  function updateDay(d: number, patch: Partial<Hours>) {
    update('hours', data.hours.map((h) => (h.dayOfWeek === d ? { ...h, ...patch } : h)));
  }
  const gmapsQuery = encodeURIComponent(`${data.line1} ${data.city} ${data.postalCode}`);
  return (
    <div className="space-y-5 reveal-stagger">
      <Field label="Branch name" required error={errors.branchName} hint="Usually the area name, e.g. Brodipet.">
        <Input value={data.branchName} onChange={(e) => update('branchName', e.target.value)} placeholder="Brodipet, Arundelpet, Lakshmipuram…" />
      </Field>
      <Field label="Address line" required error={errors.line1} hint="Building, street and area — what you'd tell a rider.">
        <Input value={data.line1} onChange={(e) => update('line1', e.target.value)} placeholder="12, 4th Lane, Brodipet" />
      </Field>
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="City" required error={errors.city}><Input value={data.city} onChange={(e) => update('city', e.target.value)} placeholder="Guntur" /></Field>
        <Field label="State"><Input value={data.state} onChange={(e) => update('state', e.target.value)} placeholder="Andhra Pradesh" /></Field>
        <Field label="PIN code" required error={errors.postalCode} hint="6 digits, e.g. 522002"><Input inputMode="numeric" maxLength={6} value={data.postalCode} onChange={(e) => update('postalCode', e.target.value)} placeholder="522002" /></Field>
      </div>
      <SearchBox
        label="Find your kitchen"
        showMapLink
        onPick={(p) => { update('latitude', p.lat); update('longitude', p.lng); }}
      />
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="Latitude">
          <Input type="number" step="any" value={data.latitude ?? ''} onChange={(e) => update('latitude', e.target.value === '' ? null : Number(e.target.value))} placeholder="12.9716" />
        </Field>
        <Field label="Longitude">
          <Input type="number" step="any" value={data.longitude ?? ''} onChange={(e) => update('longitude', e.target.value === '' ? null : Number(e.target.value))} placeholder="77.5946" />
        </Field>
        <div className="self-end">
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${gmapsQuery}`}
            target="_blank" rel="noreferrer"
            className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
          >
            Find on Google Maps <ExternalLink className="size-3.5" />
          </a>
          <p className="text-[11px] text-muted-foreground mt-0.5">Copy the link or the coordinates of your pin and paste them in the box above.</p>
          {errors.coords && <p className="text-[11px] text-destructive mt-0.5">{errors.coords}</p>}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Field label="FSSAI licence or registration number" required error={errors.fssaiLicenseNumber} hint="14 digits, printed on your certificate. We cannot approve a kitchen without it.">
          <Input inputMode="numeric" value={data.fssaiLicenseNumber} onChange={(e) => update('fssaiLicenseNumber', e.target.value)} placeholder="10020042007183" />
        </Field>
        <Field label="FSSAI valid until" required error={errors.fssaiExpiresOn} hint="The expiry date on the certificate, if it has one.">
          <FssaiValidity label="FSSAI valid until" fssaiExpiresOn={data.fssaiExpiresOn} fssaiCheckedOn={data.fssaiCheckedOn} onChange={(d) => { update('fssaiExpiresOn', d.fssaiExpiresOn); update('fssaiCheckedOn', d.fssaiCheckedOn); }} />
        </Field>
      </div>

      <div className="rounded-lg border bg-card p-4">
        <div className="font-medium text-sm mb-1">Operating hours</div>
        <p className="text-[11px] text-muted-foreground mb-3">Example: 11:00–23:00 every day with Monday closed as a weekly holiday. You can fine-tune hours after approval.</p>
        {errors.hours && <p className="text-[11px] text-destructive mb-2">{errors.hours}</p>}
        <div className="space-y-2">
          {data.hours.map((h) => (
            <div key={h.dayOfWeek} className="flex flex-wrap items-center gap-3 text-sm">
              <div className="w-12 font-medium">{DAY_NAMES[h.dayOfWeek]}</div>
              <label className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                <Switch checked={!h.closed} onCheckedChange={(v) => updateDay(h.dayOfWeek, { closed: !v })} />
                <span className="w-12">{h.closed ? 'Closed' : 'Open'}</span>
              </label>
              {!h.closed ? (
                <>
                  <Input type="time" value={minutesToTime(h.openMin)} onChange={(e) => updateDay(h.dayOfWeek, { openMin: timeToMinutes(e.target.value) })} className="h-9 w-28" />
                  <span className="text-muted-foreground">to</span>
                  <Input type="time" value={minutesToTime(h.closeMin)} onChange={(e) => updateDay(h.dayOfWeek, { closeMin: timeToMinutes(e.target.value) })} className="h-9 w-28" />
                </>
              ) : (
                <div className="text-xs text-muted-foreground">No orders accepted</div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Step 4: Menu items ─────────────────────────────────────────────────────
function StepMenu({ data, update, errors }: { data: FormData; update: <K extends keyof FormData>(k: K, v: FormData[K]) => void; errors: Errors }) {
  function addItem() { update('menuItems', [...data.menuItems, { name: '', description: '', price: 0, isVeg: null, imageUrl: '' }]); }
  function removeItem(i: number) { update('menuItems', data.menuItems.filter((_, idx) => idx !== i)); }
  function patchItem(i: number, patch: Partial<MenuItem>) { update('menuItems', data.menuItems.map((m, idx) => idx === i ? { ...m, ...patch } : m)); }
  const validCount = data.menuItems.filter((m) => m.name.trim() && m.price > 0).length;
  return (
    <div className="space-y-4 reveal-stagger">
      <div className="rounded-lg border bg-primary/5 border-primary/30 p-3 text-xs flex items-start gap-2">
        <Utensils className="size-4 text-primary mt-0.5 shrink-0" />
        <div>
          <strong>Add at least one signature dish to launch your menu.</strong> You can add the full menu after approval —
          this is just so customers see real dishes when your page goes live. After approval, the setup guide lets you load a
          full cuisine template or import a spreadsheet.
          <div className="mt-1 text-muted-foreground">Example: <b>Butter Chicken</b> · ₹360 · Non-veg · “Tandoori chicken in a velvety makhani gravy.”</div>
        </div>
      </div>
      {errors.menuItems && <p className="text-xs text-destructive">{errors.menuItems}</p>}

      <div className="space-y-3">
        {data.menuItems.map((m, i) => (
          <div key={i} className="rounded-xl border bg-card p-4">
            <div className="grid gap-4 md:grid-cols-[140px_1fr] items-start">
              <ImageUploader
                value={m.imageUrl}
                onChange={(url) => patchItem(i, { imageUrl: url ?? '' })}
                uploadUrl={SIGNUP_UPLOAD_URL}
                maxMb={5}
          folder="signup/menu-items"
                aspect="square"
                label={`Photo ${i + 1}`}
                recommended="800×800 px (square) · bright, top-down shot"
              />
              <div className="space-y-2.5">
                <div className="flex items-start gap-2">
                  <Input value={m.name} onChange={(e) => patchItem(i, { name: e.target.value })} placeholder={`Dish ${i + 1} — e.g. Butter Chicken`} className="flex-1" />
                  {data.menuItems.length > 1 && (
                    <Button type="button" size="icon" variant="ghost" onClick={() => removeItem(i)} aria-label="Remove dish">
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  )}
                </div>
                <Input value={m.description} onChange={(e) => patchItem(i, { description: e.target.value })} placeholder="Short description (optional)" />
                <div className="flex items-center gap-3">
                  <div className="relative flex-1 max-w-[180px]">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₹</span>
                    <Input type="number" min={0} step={1} value={m.price || ''} onChange={(e) => patchItem(i, { price: Number(e.target.value) })} placeholder="299" className="pl-7" />
                  </div>
                  <VegChoice label="Veg or non-veg" name={m.name} value={markOf(m.isVeg, m.name)} onChange={(v) => patchItem(i, { isVeg: v })} />
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between">
        <Button type="button" variant="outline" onClick={addItem}><Plus className="size-4" /> Add another dish</Button>
        <div className="text-xs text-muted-foreground">{validCount} {validCount === 1 ? 'dish' : 'dishes'} ready</div>
      </div>
    </div>
  );
}

// ─── Step 5: Review + submit ────────────────────────────────────────────────
function StepReview({ data, accepted, setAccepted }: { data: FormData; accepted: boolean; setAccepted: (v: boolean) => void }) {
  const validItems = data.menuItems.filter((m) => m.name.trim() && m.price > 0);
  return (
    <div className="space-y-5 reveal-stagger">
      <p className="text-sm text-muted-foreground">Final check before sending your application. Once approved you'll be able to edit everything from your admin dashboard.</p>

      <Section title="Owner">
        <Pair label="Name"  value={data.ownerName} />
        <Pair label="Email" value={data.ownerEmail} icon={Mail} />
        <Pair label="Password" value="• • • • • • • •" />
      </Section>

      <Section title="Restaurant">
        <Pair label="Name" value={data.restaurantName} />
        {data.cuisine && <Pair label="Cuisine" value={data.cuisine} />}
        {data.tagline && <Pair label="Tagline" value={data.tagline} />}
        {data.contactEmail && <Pair label="Contact email" value={data.contactEmail} />}
        {data.contactPhone && <Pair label="Contact phone" value={data.contactPhone} />}
      </Section>

      <Section title="Branch">
        <Pair label="Name" value={data.branchName} />
        <Pair label="Address" value={`${data.line1}, ${data.city} ${data.state} ${data.postalCode}`.replace(/\s+/g, ' ').trim()} />
        {data.latitude != null && data.longitude != null && <Pair label="Coordinates" value={`${data.latitude.toFixed(4)}, ${data.longitude.toFixed(4)}`} />}
        <Pair label="FSSAI" value={data.fssaiExpiresOn ? `${data.fssaiLicenseNumber}, valid until ${data.fssaiExpiresOn}` : `${data.fssaiLicenseNumber}, no end date, checked on FoSCoS on ${data.fssaiCheckedOn}`} />
        <Pair label="Hours" value={data.hours.filter((h) => !h.closed).length === 0 ? 'Closed every day (please update)' : `${data.hours.filter((h) => !h.closed).length} days/week`} />
      </Section>

      <Section title={`Starting menu (${validItems.length})`}>
        <div className="grid gap-2 md:grid-cols-2">
          {validItems.map((m, i) => (
            <div key={i} className="flex items-center gap-3 rounded-lg border bg-muted/30 p-2">
              <div className="relative size-12 shrink-0 overflow-hidden rounded-md bg-card">
                {m.imageUrl
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={imageLoader({ src: m.imageUrl, width: 256 })} loading="lazy" alt="" className="h-full w-full object-cover" />
                  : <div className="grid place-items-center h-full text-[10px] text-muted-foreground">No img</div>}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium truncate" translate="no">{m.name}</div>
                <div className="text-xs text-muted-foreground">₹{m.price} · {markOf(m.isVeg, m.name) ? 'Veg' : 'Non-veg'}</div>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="What it costs">
        <Pair label="Commission" value={`${DEFAULT_COMMISSION_PCT}% of food sales`} />
        <Pair label="Online payments" value={`${DEFAULT_PAYMENT_FEE_PCT}% when ${brand.name} collects the payment`} />
        <p className="text-xs text-muted-foreground">
          {GST_ON_FEE_PCT}% GST is added to these fees. Commission is charged on food after your own discounts, never on GST, packing or delivery.
          These are the standard rates. If we agree a different rate with you, it is shown in your settlement report.
        </p>
      </Section>

      <label className="flex items-start gap-3 rounded-lg border p-4 text-sm">
        <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
        <span>
          I have read and accept the <a href="/partner-terms" target="_blank" rel="noopener" className="text-primary underline">partner terms</a>, including the commission above.
        </span>
      </label>

      <p className="text-xs text-muted-foreground">
        Submitting sends your restaurant for review. Customers see it once it is approved and you press Go live. Sign in with <strong>{data.ownerEmail}</strong> to see the decision.
      </p>
    </div>
  );
}

// ─── helpers ────────────────────────────────────────────────────────────────
function Field({ label, children, required, className = '', hint, error }: { label: string; children: React.ReactNode; required?: boolean; className?: string; hint?: string; error?: string }) {
  const id = useId();
  return (
    <div className={`space-y-1.5 ${className}`}>
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">{label}{required && <span className="text-destructive ml-0.5">*</span>}</Label>
      {/* The first child is the box the label belongs to. */}
      {Children.map(children, (c, i) => (i === 0 && isValidElement<{ id?: string }>(c) ? cloneElement(c, { id }) : c))}
      {error ? <p className="text-[11px] text-destructive" role="alert">{error}</p> : hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

type Errors = Partial<Record<string, string>>;

/** Per-step validation with plain-language, example-bearing messages. */
function stepErrors(step: number, d: FormData): Errors {
  const e: Errors = {};
  const put = (k: string, m: string | null) => { if (m) e[k] = m; };
  if (step === 0) {
    put('ownerName', d.ownerName.trim().length >= 2 ? null : 'Enter your name, e.g. Priya Sharma.');
    put('ownerEmail', validateEmail(d.ownerEmail, { required: true }));
    put('ownerPassword', d.ownerPassword.length >= 12 ? null : 'Use at least 12 characters.');
  }
  if (step === 1) {
    put('restaurantName', d.restaurantName.trim().length >= 2 ? null : 'Enter your restaurant name, e.g. The Saffron Kitchen.');
    put('contactEmail', validateEmail(d.contactEmail));
    put('contactPhone', validateIndianPhone(d.contactPhone, { required: true }));
  }
  if (step === 2) {
    put('branchName', d.branchName.trim().length >= 2 ? null : 'Name this branch, e.g. Brodipet.');
    put('line1', d.line1.trim().length >= 2 ? null : 'Enter the street address.');
    put('city', d.city.trim() ? null : 'City is required.');
    put('postalCode', validatePinCode(d.postalCode));
    if (d.latitude != null || d.longitude != null) put('coords', validateIndiaLatLng(d.latitude, d.longitude));
    const fssai = fssaiBlocker(d.fssaiLicenseNumber, d.fssaiExpiresOn, d.fssaiCheckedOn);
    // The date is only looked at once the number is right.
    if (fssai) put(validateFssai(d.fssaiLicenseNumber) ? 'fssaiLicenseNumber' : 'fssaiExpiresOn', fssai);
    put('hours', d.hours.every((h) => h.closed) ? 'Open at least one day a week.'
      : d.hours.some((h) => !h.closed && h.closeMin === h.openMin) ? 'Opening and closing time can\'t be the same — switch the day off if you are closed.' : null);
  }
  if (step === 3) {
    put('menuItems', d.menuItems.some((m) => m.name.trim() && m.price > 0) ? d.menuItems.some((m) => m.name.trim() && m.price > 0 && markOf(m.isVeg, m.name) === null) ? 'Choose veg or non-veg for every dish. Egg counts as non-veg.' : null
      : 'Add at least one dish with a name and a price above ₹0.');
  }
  return e;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="text-xs font-semibold uppercase tracking-wider text-primary mb-2">{title}</div>
      <div className="space-y-1.5">{children}</div>
    </div>
  );
}

function Pair({ label, value, icon: Icon }: { label: string; value: string; icon?: any }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      {Icon && <Icon className="size-3.5 text-muted-foreground shrink-0" />}
      <span className="text-muted-foreground w-32 shrink-0">{label}</span>
      <span className="font-medium truncate">{value}</span>
    </div>
  );
}

// ─── success screen ─────────────────────────────────────────────────────────
function SuccessScreen({ email, onEdit }: { email: string; onEdit: () => void }) {
  return (
    <Card className="border-success/40">
      <CardContent className="p-8 text-center md:p-10">
        <CheckCircle2 className="mx-auto size-14 text-success" />
        <h1 className="display mt-4 text-3xl font-semibold">Application received</h1>
        <p className="mx-auto mt-2 max-w-md text-muted-foreground">Our team will review it, including your FSSAI licence.</p>
        <ol className="mx-auto mt-6 max-w-md list-decimal space-y-1.5 rounded-xl border bg-card p-4 pl-9 text-left text-sm">
          <li>Sign in with <span className="break-all font-medium">{email}</span> to see whether your application is under review, approved or not approved.</li>
          <li>Once approved, the same sign-in opens the setup guide: full menu, delivery zones, staff logins and QR code.</li>
          <li>Finish the setup guide and press Go live. Customers see your restaurant from then on.</li>
        </ol>
        {/* Shown to everyone: the server does not say whether an address already has an account. */}
        <div className="mx-auto mt-4 max-w-md rounded-xl border border-warning/40 bg-warning/5 p-4 text-left text-sm">
          <p><strong>Already have a Flavrly account with this email?</strong> Then no new application was made and nothing was changed. Sign in with your existing password, or send the form again with another email.</p>
          <p className="mt-2 text-muted-foreground">If we email you a link, open it to confirm the address.</p>
          <Button type="button" variant="outline" size="sm" className="mt-3 min-h-11" onClick={onEdit}>Use another email</Button>
        </div>
        <Button asChild size="lg" className="mt-8">
          <Link href="/login?mode=admin&next=/admin">Check application status</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
