'use client';
import { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatIst } from '@/lib/ist';

interface Key { id: string; label: string; createdAt: string; expiresAt: string; revokedAt: string | null; lastUsedAt: string | null }

export function BugKeys() {
  const [keys, setKeys] = useState<Key[]>([]);
  const [label, setLabel] = useState('');
  const [days, setDays] = useState('90');
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch('/api/platform/bugs/keys').catch(() => null);
    if (r?.ok) setKeys((await r.json()).keys);
    else toast.error('The access keys could not be loaded.');
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function change(url: string, init: RequestInit) {
    setBusy(true);
    try {
      const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init });
      const d = await r.json().catch(() => null);
      if (!r.ok) {
        toast.error(r.status === 403 ? 'Sign in with your Google Authenticator code first. Creating a key needs it.' : d?.error ?? 'That did not work. Please try again.');
        return null;
      }
      void load();
      return d;
    } catch {
      toast.error('No connection. Please try again.');
      return null;
    } finally {
      setBusy(false);
    }
  }
  async function create(e: React.FormEvent) {
    e.preventDefault();
    const d = await change('/api/platform/bugs/keys', { method: 'POST', body: JSON.stringify({ label, days: Number(days) }) });
    if (d) { setToken(d.token); setLabel(''); }
  }
  async function revoke(k: Key) {
    if (!window.confirm(`Switch off the key "${k.label}"? Anything that uses it stops working at once.`)) return;
    if (await change(`/api/platform/bugs/keys/${k.id}`, { method: 'DELETE' })) toast.success('Key switched off');
  }

  const now = Date.now();
  return (
    <Card>
      <CardContent className="p-4 sm:p-5 space-y-4">
        <div>
          <h2 className="font-semibold">Access keys for Claude</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            A key lets the script <code className="font-mono text-xs">scripts/bug-reports.mjs</code> download these reports and pictures. It can only read bug reports.
            Anyone with the key can see them, so keep it on your own computer and never put it in the code or on GitHub.
          </p>
        </div>
        <form onSubmit={create} className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 space-y-1.5"><Label htmlFor="key-label">Name</Label><Input id="key-label" required minLength={2} maxLength={60} placeholder="My laptop" value={label} onChange={(e) => setLabel(e.target.value)} /></div>
          <div className="space-y-1.5">
            <Label htmlFor="key-days">Works for</Label>
            <select id="key-days" className="block h-10 rounded-md border bg-background px-2 text-sm" value={days} onChange={(e) => setDays(e.target.value)}>
              <option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option><option value="365">1 year</option>
            </select>
          </div>
          <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : <KeyRound aria-hidden />} Create key</Button>
        </form>
        {token && (
          <div role="status" className="space-y-2 rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm">
            <p className="font-medium">Copy this key now. It is not shown again.</p>
            <code data-bug-mask className="block select-all break-all font-mono text-xs">{token}</code>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => navigator.clipboard.writeText(token).then(() => toast.success('Copied'), () => toast.error('Could not copy. Select the key and copy it yourself.'))}><Copy aria-hidden /> Copy</Button>
              <Button size="sm" variant="ghost" onClick={() => setToken(null)}>I saved it</Button>
            </div>
            <p className="text-xs text-muted-foreground">Save it in the file <code className="font-mono">~/.flavrly/bug-reports-key</code> on your computer.</p>
          </div>
        )}
        <ul className="divide-y text-sm">
          {keys.map((k) => {
            const state = k.revokedAt ? 'Switched off' : new Date(k.expiresAt).getTime() < now ? 'Expired' : `Works until ${formatIst(new Date(k.expiresAt))}`;
            return (
              <li key={k.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{k.label}</div>
                  <div className="text-xs text-muted-foreground">{state} · {k.lastUsedAt ? `last used ${formatIst(new Date(k.lastUsedAt))}` : 'never used'}</div>
                </div>
                {state.startsWith('Works') && <Button size="sm" variant="outline" disabled={busy} onClick={() => revoke(k)}>Switch off</Button>}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
