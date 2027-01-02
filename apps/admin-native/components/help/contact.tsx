/** "Still need help?": a message to the support team of Flavrly, the same inbox as from the website. */
import { useState } from 'react';
import { Button, Card, Field, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { saidBy } from '@/lib/menu';
import { useDraft } from '@/lib/support-drafts';

export function ContactSupport({ context }: { /** Added below the message, so the team knows where the person was. */ context?: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText, clear] = useDraft('contact-support');
  const [order, setOrder] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ticket, setTicket] = useState<string | null>(null);
  async function send() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ ticket: { id: string } }>('/api/support/tickets', { json: { type: 'OTHER', message: context ? `${text.trim()}\n\n— ${context}` : text.trim(), orderId: order.trim() || undefined } });
      haptic.done();
      clear();
      setTicket(r.ticket.id);
    } catch (e) { haptic.refused(); setError(saidBy(e)); } finally { setBusy(false); }
  }
  return (
    <Card>
      <Txt v="heading">Still need help?</Txt>
      {ticket ? (
        <>
          <Txt>Your message is with the Flavrly support team. Your ticket number:</Txt>
          <Txt v="strong" translate="no" selectable>{ticket}</Txt>
        </>
      ) : !open ? (
        <>
          <Txt color="muted">Send a message to the Flavrly support team.</Txt>
          <Button kind="outline" icon="help-buoy-outline" title="Contact support" onPress={() => setOpen(true)} />
        </>
      ) : (
        <>
          <Field label="What do you need help with?" value={text} onChangeText={setText} multiline maxLength={1800} style={{ minHeight: 110, textAlignVertical: 'top' }} />
          <Field label="Order code (optional)" value={order} onChangeText={setOrder} maxLength={64} autoCapitalize="characters" autoCorrect={false} />
          {error ? <Txt v="small" color="danger" accessibilityLiveRegion="polite">{error}</Txt> : null}
          <Button icon="send" title="Send" busy={busy} disabled={text.trim().length < 3} onPress={() => void send()} />
        </>
      )}
    </Card>
  );
}
