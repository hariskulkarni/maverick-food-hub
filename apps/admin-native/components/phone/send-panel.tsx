/** Every way to get the payment link to the customer. Nothing goes out without a tap here, and opening an app is not counted as sent until staff say so. */
import { useState } from 'react';
import { Linking, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import Svg, { Path } from 'react-native-svg';
import { Button, Card, Sheet, Skeleton, Txt, useFeedback } from '@/components/ui';
import { Note } from '@/components/menu/parts';
import { useNow } from '@/components/orders';
import { clock } from '@/lib/format';
import { countdown, digitGroups, MAX_SENDS, SEND_GAP_MS, type Channel, type PhoneRow } from '@/lib/phone-order';
import { radius, space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';
import { phoneSend, said } from './use';

const ASK: Record<Channel, { title: string; body: string }> = {
  WHATSAPP: { title: 'Did you press send in WhatsApp?', body: 'WhatsApp opened with the message ready. It goes out only when you press send there.' },
  SMS: { title: 'Did you press send in your messages?', body: 'The text is ready in your messages app. It goes out only when you press send there.' },
  COPY: { title: 'Link copied', body: 'Paste it into a message to the customer and send it.' },
};

export function SendPanel({ row, restaurantId, onChanged }: { row: PhoneRow; restaurantId: string; onChanged: () => Promise<void> }) {
  const { toast } = useFeedback();
  const now = useNow(1000);
  const [asking, setAsking] = useState<Channel | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState(false);
  const [message, setMessage] = useState(false);
  const left = Date.parse(row.expiresAt) - now;
  const wait = row.lastSentAt ? Math.max(0, Date.parse(row.lastSentAt) + SEND_GAP_MS - now) : 0;

  async function post(path: 'sent' | 'send', channel: Channel) {
    setBusy(true);
    setError(null);
    try {
      await phoneSend(restaurantId, `/${row.id}/${path}`, { channel });
      setAsking(null);
      toast(path === 'send' ? 'Message sent. Ask the customer if it has arrived.' : 'Marked as sent. Ask the customer if it has arrived.');
    } catch (e) { setError(said(e)); }
    await onChanged();
    setBusy(false);
  }
  async function openApp(channel: 'WHATSAPP' | 'SMS') {
    setError(null);
    try { await Linking.openURL(channel === 'SMS' ? row.smsUrl : row.whatsappUrl); setAsking(channel); } catch { setError('This phone has no app for it. Copy the link instead.'); }
  }

  // Only our own sending has a limit; staff can always send from their own phone.
  const auto = row.sendCount >= MAX_SENDS ? [] : (['whatsapp', 'sms'] as const).filter((x) => row.canAutoSend[x]);
  /** The text already went out, or just failed: then the staff phone is the next thing to try. */
  const ownFirst = row.text === 'SENT' || row.text === 'FAILED';
  const autoButtons = auto.map((x) => (
    <Button key={x} kind={ownFirst ? 'outline' : 'primary'} icon={x === 'sms' ? 'chatbox-ellipses' : 'logo-whatsapp'} disabled={busy || wait > 0} onPress={() => void post('send', x === 'sms' ? 'SMS' : 'WHATSAPP')}
      title={wait > 0 ? `You can send again in ${countdown(wait)}` : x === 'whatsapp' ? 'Send the WhatsApp message for me' : row.text === 'SENT' ? 'Send the text again' : 'Send the text message for me'} />
  ));

  return (
    <Card>
      <Txt v="heading" accessibilityRole="header">Send the payment link</Txt>
      <Txt num>{`To ${digitGroups(row.phone)}. The link works until ${clock(row.expiresAt)}.`}</Txt>
      {left > 0 && <Txt v="small" color="muted" num>{`${countdown(left)} left`}</Txt>}
      {row.text === 'SENT' && <Note tone="info">The text was sent. Ask the customer if it has arrived.</Note>}
      {row.text === 'FAILED' && <Note tone={row.sendCount ? 'warning' : 'danger'}>{row.sendCount ? 'The text was not sent, but the link went out another way. Ask the customer if it has arrived.' : 'The text was not sent. The order is saved. Send the link from your own phone now.'}</Note>}
      {row.text === 'ENDED' && <Note>The link in the text no longer works. Send the customer the link again.</Note>}
      {row.text === null && row.sendCount > 0 && <Note tone="info">The link was sent. Ask the customer if it has arrived.</Note>}

      {!ownFirst && autoButtons}
      <Button kind={auto.length && !ownFirst ? 'outline' : 'primary'} icon="logo-whatsapp" title="Send on WhatsApp" disabled={busy} onPress={() => void openApp('WHATSAPP')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button kind="outline" icon="chatbox-ellipses-outline" title="Text message" disabled={busy} onPress={() => void openApp('SMS')} style={{ flexGrow: 1 }} />
        <Button kind="outline" icon="copy-outline" title="Copy link" disabled={busy} onPress={() => void Clipboard.setStringAsync(row.link).then(() => setAsking('COPY'))} style={{ flexGrow: 1 }} />
      </View>
      {ownFirst && autoButtons}

      {asking && (
        <Card tone="primary">
          <Txt v="strong" accessibilityLiveRegion="polite">{ASK[asking].title}</Txt>
          <Txt v="small">{ASK[asking].body}</Txt>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button icon="checkmark" title="Yes, I sent it" busy={busy} onPress={() => void post('sent', asking)} style={{ flex: 1 }} />
            <Button kind="outline" title="Not sent" disabled={busy} onPress={() => setAsking(null)} style={{ flex: 1 }} />
          </View>
        </Card>
      )}
      {error ? <Note tone="danger">{error}</Note> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <Button kind="plain" icon="qr-code-outline" title="Show QR code" onPress={() => setQr(true)} style={{ flexGrow: 1 }} />
        <Button kind="plain" icon="eye-outline" title="See the message" onPress={() => setMessage(true)} style={{ flexGrow: 1 }} />
      </View>
      <Sheet open={message} onClose={() => setMessage(false)} title="The message"><Txt selectable translate="no">{row.message}</Txt></Sheet>
      <Sheet open={qr} onClose={() => setQr(false)} title="QR code with the payment link">{qr && <Qr id={row.id} restaurantId={restaurantId} />}</Sheet>
    </Card>
  );
}

/** The squares come from our own server: a payment link is never given to a drawing service. */
function Qr({ id, restaurantId }: { id: string; restaurantId: string }) {
  const load = useLoad<{ rows: string[] }>(`/api/app/admin/phone/${id}/qr?${new URLSearchParams({ restaurantId })}`);
  const rows = load.data?.rows;
  if (load.error && !rows) return <Note>The code could not be drawn. Copy the link instead.</Note>;
  if (!rows) return <Skeleton height={240} count={1} />;
  const d = rows.flatMap((r, y) => [...r].flatMap((b, x) => (b === '1' ? [`M${x + 2} ${y + 2}h1v1h-1z`] : []))).join('');
  return (
    <>
      {/* Black on white in the dark theme too: cameras need it. */}
      <View accessible accessibilityRole="image" accessibilityLabel="QR code with the payment link" style={{ alignSelf: 'center', width: 240, height: 240, borderRadius: radius.md, overflow: 'hidden', backgroundColor: '#fff' }}>
        <Svg width={240} height={240} viewBox={`0 0 ${rows.length + 4} ${rows.length + 4}`}><Path d={d} fill="#000" /></Svg>
      </View>
      <Txt v="small" color="muted" style={{ textAlign: 'center' }}>The customer points their phone camera at it.</Txt>
    </>
  );
}
