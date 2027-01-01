'use client';
/**
 * Customer self-service: edit the name or remove the email (PATCH
 * /api/customer/me; an email is only ever added by Google sign-in), and change
 * the mobile number — which always needs an OTP to the new number
 * (VerifyPhoneFlow → /api/customer/phone/*).
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { BadgeCheck, Pencil, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { VerifyPhoneFlow } from '@/components/auth/customer/onboarding/verify-phone-flow';

export function EditProfile({
  name, email, phone, phoneVerified = false,
}: { name: string | null; email: string | null; phone: string | null; phoneVerified?: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [changingPhone, setChangingPhone] = useState(false);
  const [n, setN] = useState(name ?? '');
  const [removeEmail, setRemoveEmail] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!n.trim()) return toast.error('Name cannot be empty.');
    setBusy(true);
    try {
      const r = await fetch('/api/customer/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: n.trim(), ...(removeEmail ? { email: '' } : {}) }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return toast.error(d.error || 'Could not save your profile.');
      toast.success('Profile updated');
      setEditing(false);
      setRemoveEmail(false);
      router.refresh();
    } catch {
      toast.error('Could not reach the server. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardContent className="p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">Your details</h3>
          {!editing && (
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}><Pencil className="size-3.5" /> Edit</Button>
          )}
        </div>
        {!editing ? (
          <dl className="grid gap-2 text-sm sm:grid-cols-3">
            <div className="min-w-0"><dt className="text-xs text-muted-foreground">Name</dt><dd className="truncate" translate="no">{name || '—'}</dd></div>
            <div className="min-w-0"><dt className="text-xs text-muted-foreground">Email</dt><dd className="break-all" translate="no">{email || '—'}</dd></div>
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Phone</dt>
              <dd className="flex min-w-0 items-center gap-1.5">
                <span className="truncate" translate="no">{phone || '—'}</span>
                {phone && phoneVerified && <BadgeCheck className="size-4 shrink-0 text-success" aria-label="Verified" />}
              </dd>
            </div>
          </dl>
        ) : (
          <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); void save(); }}>
            <div>
              <Label htmlFor="profile-name">Name</Label>
              <Input id="profile-name" value={n} onChange={(ev) => setN(ev.target.value)} maxLength={80} autoComplete="name" required />
            </div>
            {email && (
              <div className="text-sm">
                <p className="font-medium">Email</p>
                <p className="break-all" translate="no">{email}</p>
                <p className="text-xs text-muted-foreground">This comes from Google sign-in and can&apos;t be changed here.</p>
                {/* Without a verified phone, the email is the only way back into the account. */}
                {phoneVerified && (
                  <label className="mt-1 flex min-h-11 items-center gap-2">
                    <input type="checkbox" checked={removeEmail} onChange={(ev) => setRemoveEmail(ev.target.checked)} /> Remove this email
                  </label>
                )}
              </div>
            )}
            <p className="text-xs text-muted-foreground">To change your phone number, use “Change number” below — we&apos;ll verify the new one by OTP.</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => { setEditing(false); setN(name ?? ''); setRemoveEmail(false); }}>Cancel</Button>
            </div>
          </form>
        )}
        {!editing && (
          <div className="border-t pt-3">
            {changingPhone ? (
              <div className="max-w-md space-y-3">
                <h4 className="text-sm font-semibold">{phone ? 'Change your mobile number' : 'Add your mobile number'}</h4>
                <VerifyPhoneFlow
                  mode={phoneVerified ? 'change' : 'add'}
                  next="/profile"
                  onCancel={() => setChangingPhone(false)}
                  onVerified={() => {
                    toast.success('Mobile number updated');
                    setChangingPhone(false);
                    router.refresh();
                  }}
                />
              </div>
            ) : (
              <Button size="sm" variant="outline" className="min-h-11" onClick={() => setChangingPhone(true)}>
                <Smartphone className="size-3.5" /> {phone ? 'Change number' : 'Add mobile number'}
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
