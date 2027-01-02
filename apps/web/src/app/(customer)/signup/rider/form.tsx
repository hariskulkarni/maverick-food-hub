'use client';
import { useId, useRef, useState } from 'react';
import { DecoyField } from '../decoy-field';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { toast } from 'sonner';
import { reportApiError } from '@/lib/api-error';
import { RIDER_MIN_AGE } from '@/lib/rider-age';

const ANY = 'any';

export function RiderSignupForm({ restaurants, agreement, children }: {
  restaurants: { id: string; name: string; cuisine: string | null }[];
  agreement: { version: string; language: 'en' | 'te'; accept: string } | null;
  /** The text of the rider agreement. */
  children: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const decoy = useRef<HTMLInputElement>(null);
  const [data, setData] = useState({
    restaurantId: ANY,
    name: '',
    phone: '',
    dateOfBirth: '',
    vehicleType: 'BIKE',
    vehicleNumber: '',
    notes: ''
  });

  if (submitted)
    return (
      <Card><CardContent className="p-6 text-center">
        <h2 className="display text-2xl font-semibold">Application received.</h2>
        <p className="mt-2 text-muted-foreground">
          We have your details, and our team will look at them. To see if you are approved, check your status or sign in on the
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full load, so the login page gets its own stricter script policy */}
          <a href="/rider/login" className="text-primary underline ml-1">rider sign-in page</a> with <strong translate="no">{data.phone}</strong>.
        </p>
      </CardContent></Card>
    );

  return (
    <Card>
      <CardContent className="p-6">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              const r = await fetch('/api/signup/rider', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...data, ...(agreement && agreed ? { agreementVersion: agreement.version, agreementLanguage: agreement.language } : {}), restaurantId: data.restaurantId === ANY ? undefined : data.restaurantId, faxNumber: decoy.current?.value }) });
              if (!r.ok) { await reportApiError(r, 'Application not sent'); return; }
              setSubmitted(true);
            } catch (e) { toast.error((e as Error).message); }
            finally { setBusy(false); }
          }}
        >
          <div className="rounded-lg border bg-muted/30 p-3 text-sm">
            <p className="font-medium">Two ways to ride</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
              <li>Fleet rider: you get orders from many restaurants. Every new rider starts like this.</li>
              <li>Dedicated rider: you ride only for one restaurant or its group. After we approve you, a restaurant can ask you by your phone number. You can say yes or no.</li>
            </ul>
          </div>
          <div>
            <Label htmlFor="rider-restaurant">Favourite restaurant (optional)</Label>
            <Select value={data.restaurantId} onValueChange={(v) => setData({ ...data, restaurantId: v })}>
              <SelectTrigger id="rider-restaurant" className="mt-1"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>No preference</SelectItem>
                {restaurants.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}{r.cuisine ? ` · ${r.cuisine}` : ''}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="mt-1 text-xs text-muted-foreground">This only tells our team what you like. It does not make you a dedicated rider of this restaurant.</p>
          </div>
          <Field label="Your name" value={data.name} onChange={(v) => setData({ ...data, name: v })} required />
          <div>
            <Field label="Mobile number" value={data.phone} onChange={(v) => setData({ ...data, phone: v })} placeholder="+919876500099" required />
            <p className="mt-1 text-xs text-muted-foreground">Use a number that has no Flavrly account yet, also not as a customer. We cannot approve a number that already has an account.</p>
          </div>
          <div>
            <Field label="Date of birth" type="date" autoComplete="bday" value={data.dateOfBirth} onChange={(v) => setData({ ...data, dateOfBirth: v })} required />
            <p className="mt-1 text-xs text-muted-foreground">You must be {RIDER_MIN_AGE} or older. Our team compares the date with your ID document.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="rider-vehicle">Vehicle</Label>
              <Select value={data.vehicleType} onValueChange={(v) => setData({ ...data, vehicleType: v })}>
                <SelectTrigger id="rider-vehicle" className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="BIKE">Bike</SelectItem>
                  <SelectItem value="SCOOTER">Scooter</SelectItem>
                  <SelectItem value="BICYCLE">Bicycle</SelectItem>
                  <SelectItem value="CAR">Car</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Field label="Vehicle number" value={data.vehicleNumber} onChange={(v) => setData({ ...data, vehicleNumber: v })} />
          </div>
          {data.vehicleType === 'BICYCLE' && <p className="text-xs text-muted-foreground">With a bicycle you only need an identity document: no driving licence, RC or insurance.</p>}
          <div>
            <Label htmlFor="rider-notes">Anything else (availability, zones)</Label>
            <Textarea id="rider-notes" className="mt-1" rows={3} maxLength={2000} value={data.notes} onChange={(e) => setData({ ...data, notes: e.target.value })} />
          </div>
          {agreement && (
            <div>
              {children}
              <label className="mt-2 flex min-h-11 items-center gap-3 text-sm font-semibold">
                <input type="checkbox" required checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="size-5 shrink-0 accent-primary" />
                <span>{agreement.accept}</span>
              </label>
            </div>
          )}
          <DecoyField ref={decoy} />
          <Button type="submit" disabled={busy} className="w-full" size="lg">
            {busy ? 'Submitting…' : 'Apply'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function Field({ label, value, onChange, ...rest }: { label: string; value: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const id = useId();
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} className="mt-1" value={value} onChange={(e) => onChange(e.target.value)} {...(rest as any)} />
    </div>
  );
}
