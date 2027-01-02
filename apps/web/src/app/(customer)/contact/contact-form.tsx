'use client';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { reportApiError } from '@/lib/api-error';

const fieldCls = 'mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm';

/** The same topics as in /api/support/contact. */
const TOPICS = [
  ['order', 'Help with an order'],
  ['refund', 'Refund or payment'],
  ['account', 'My account'],
  ['privacy', 'Privacy or my data'],
  ['restaurant', 'Restaurant partnership'],
  ['rider', 'Riding with us'],
  ['careers', 'A job with us'],
  ['complaint', 'Complaint'],
  ['other', 'Something else'],
];

/** Public contact form → POST /api/support/contact (creates a support ticket). */
export function ContactForm({ topic }: { topic?: string | string[] }) {
  const [busy, setBusy] = useState(false);
  // The ticket number once sent ('' when the server gave none) and the customer's own text.
  const [sent, setSent] = useState<{ ticketId: string; message: string } | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const body = {
      name: String(fd.get('name') ?? ''),
      email: String(fd.get('email') ?? ''),
      topic: String(fd.get('topic') ?? 'other'),
      message: String(fd.get('message') ?? ''),
      website: String(fd.get('website') ?? '')
    };
    setBusy(true);
    try {
      const res = await fetch('/api/support/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) {
        await reportApiError(res, 'Could not send your message');
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { ticketId?: string };
      form.reset();
      setSent({ ticketId: data.ticketId ?? '', message: body.message });
      toast.success('Message sent. Our support team will reply by email.');
    } catch {
      toast.error('Could not send your message. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (sent !== null) {
    return (
      <div className="mt-4 rounded-md border bg-muted/30 p-4 text-sm" role="status">
        {sent.ticketId && (
          <p className="mb-2">
            Your ticket number: <strong className="break-all font-mono">{sent.ticketId}</strong>. Please keep it.
          </p>
        )}
        <p>Thanks — your message has reached our support team. We&apos;ll reply to the email you gave.</p>
        <p className="mt-2">We acknowledge every complaint within 24 hours and resolve it within 7 days.</p>
        <p className="mt-3 font-medium">Your message</p>
        <p className="mb-3 whitespace-pre-wrap break-words text-muted-foreground" translate="no">{sent.message}</p>
        <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={() => setSent(null)}>
          Send another
        </button>
      </div>
    );
  }

  return (
    <form className="mt-4 space-y-4" aria-label="Contact form" onSubmit={onSubmit}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="contact-name" className="text-sm font-medium">Your name</label>
          <input id="contact-name" name="name" type="text" autoComplete="name" required minLength={2} maxLength={80} className={fieldCls} />
        </div>
        <div>
          <label htmlFor="contact-email" className="text-sm font-medium">Email</label>
          <input id="contact-email" name="email" type="email" autoComplete="email" required maxLength={120} className={fieldCls} />
        </div>
      </div>
      <div>
        <label htmlFor="contact-topic" className="text-sm font-medium">Topic</label>
        <select id="contact-topic" name="topic" defaultValue={TOPICS.some(([v]) => v === topic) ? topic : 'order'} className={fieldCls}>
          {TOPICS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="contact-message" className="text-sm font-medium">Message</label>
        <textarea id="contact-message" name="message" rows={4} required minLength={10} maxLength={2000} className={fieldCls} />
      </div>
      {/* Honeypot: hidden from people, bots tend to fill it. */}
      <div className="hidden" aria-hidden="true">
        <label htmlFor="contact-website">Website</label>
        <input id="contact-website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>
      <Button type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send message'}</Button>
    </form>
  );
}
