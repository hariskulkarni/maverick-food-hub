'use client';
import { useEffect, useState } from 'react';
import { Camera, ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { bugLog } from '@/lib/bug-log';
import { shrinkPicture, takePicture } from './capture';

export function BugReportSheet({ picture: first, log, path, onClose }: {
  picture: Blob | null; log: ReturnType<typeof bugLog>; path: string; onClose: () => void;
}) {
  const [picture, setPicture] = useState(first);
  const [preview, setPreview] = useState<string | null>(null);
  const [note, setNote] = useState(first ? null : 'The picture could not be taken.');
  const [message, setMessage] = useState('');
  const [contact, setContact] = useState('');
  const [retaking, setRetaking] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!picture) return setPreview(null);
    const url = URL.createObjectURL(picture);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [picture]);

  async function retake() {
    setRetaking(true); // closes the form so it is not in the picture
    await new Promise((r) => setTimeout(r, 300));
    const p = await takePicture();
    setRetaking(false);
    setPicture(p);
    setNote(p ? null : 'The picture could not be taken.');
  }

  async function attach(file: File | undefined) {
    if (!file) return;
    const p = await shrinkPicture(file);
    if (!p) return void toast.error('This file is not a picture we can read. Choose a JPEG or PNG.');
    setPicture(p);
    setNote(null);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (message.trim().length < 3) return setError('Tell us in a few words what went wrong.');
    setError(null);
    setSending(true);
    try {
      const form = new FormData();
      form.set('report', JSON.stringify({
        message, contact: contact.trim() || null, path, source: 'web', ...log,
        at: new Date().toISOString(),
        device: navigator.userAgent.slice(0, 400), screen: `${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}`,
        online: navigator.onLine, pictureNote: picture ? null : note,
      }));
      if (picture) form.set('picture', picture, 'screen.jpg');
      const r = await fetch('/api/bug-reports', { method: 'POST', body: form });
      const body = (await r.json().catch(() => null)) as { id?: string; error?: string } | null;
      if (!r.ok) return setError(body?.error ?? 'The report could not be sent. Please try again.');
      toast.success('Thank you. The Flavrly team has your report.');
      onClose();
    } catch {
      setError('No connection. Your text is still here, so try again when you are back online.');
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={!retaking} onOpenChange={(o) => { if (!o && !sending) onClose(); }}>
      <DialogContent className="z-[70]" data-bug-ui>
        <DialogHeader>
          <DialogTitle>Report a bug</DialogTitle>
          <DialogDescription>Goes to the Flavrly team. For help with an order, use Help instead.</DialogDescription>
        </DialogHeader>
        <form onSubmit={send} className="space-y-4">
          <div className="flex gap-3">
            {preview
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={preview} alt="The picture of your screen that will be sent" className="max-h-44 w-32 shrink-0 rounded-md border object-contain object-top" />
              : <p className="grid min-h-24 w-32 shrink-0 place-items-center rounded-md border border-dashed p-2 text-center text-xs text-muted-foreground">{note ?? 'No picture'}</p>}
            <div className="flex flex-col items-start gap-1">
              <Button type="button" variant="ghost" size="sm" onClick={retake}><Camera aria-hidden /> {preview ? 'Retake' : 'Take a picture'}</Button>
              {preview && <Button type="button" variant="ghost" size="sm" onClick={() => { setPicture(null); setNote('Removed by the sender.'); }}><Trash2 aria-hidden /> Remove</Button>}
              <Button type="button" variant="ghost" size="sm" asChild>
                <label className="cursor-pointer focus-within:ring-2 focus-within:ring-ring">
                  <ImagePlus aria-hidden /> Use my own
                  <input type="file" accept="image/*" className="sr-only" onChange={(e) => { void attach(e.target.files?.[0]); e.target.value = ''; }} />
                </label>
              </Button>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bug-message">What went wrong?</Label>
            <Textarea id="bug-message" rows={3} maxLength={4000} value={message} onChange={(e) => setMessage(e.target.value)}
              placeholder="What did you do, and what happened?" aria-invalid={Boolean(error)} aria-describedby={error ? 'bug-error' : undefined} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bug-contact">Phone or email, if we may contact you (optional)</Label>
            <Input id="bug-contact" maxLength={200} value={contact} onChange={(e) => setContact(e.target.value)} />
          </div>
          <p className="text-xs text-muted-foreground">
            We send the picture as you see it above, this page&apos;s address, your account if you are signed in, your browser and
            screen size, and the last errors, failed requests and pages of this tab. Passwords, codes and card fields are covered.
            Remove the picture if it shows something private.
          </p>
          {error && <p id="bug-error" role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={sending}>{sending && <Loader2 className="animate-spin" aria-hidden />} Send report</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
