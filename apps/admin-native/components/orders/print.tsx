/** Kitchen ticket, bill and invoice: the server's own pages, sent to the Android print service or shared as a PDF. */
import { useState } from 'react';
import { View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Button, Row, Sheet, Txt, useFeedback, type IconName } from '@/components/ui';
import { API_BASE, api, ApiError, USER_AGENT } from '@/lib/api';
import { pagePoints, savedPaper, type SavedPrinter } from '@/lib/receipts';
import { moneyNeverArrived, type Order } from '@/lib/orders';
import { space } from '@/lib/theme';

type Kind = 'kot' | 'bill' | 'invoice';
const KINDS: { kind: Kind; title: string; sub: string; icon: IconName }[] = [
  { kind: 'kot', title: 'KOT', sub: 'The ticket for the kitchen', icon: 'restaurant-outline' },
  { kind: 'bill', title: 'Bill', sub: 'The receipt for a bill printer', icon: 'receipt-outline' },
  { kind: 'invoice', title: 'Invoice PDF', sub: 'A full page for the customer', icon: 'document-text-outline' },
];

/** The paper names the customer. The print service or the other app may still be reading it. */
const dropLater = (uri: string) => void setTimeout(() => { try { const f = new File(uri); if (f.exists) f.delete(); } catch { /* the system clears its cache */ } }, 60_000);

async function invoiceFile(o: Order): Promise<string> {
  const res = await fetch(`${API_BASE}/api/admin/orders/${o.id}/invoice.pdf`, { credentials: 'include', headers: { 'User-Agent': USER_AGENT } })
    .catch(() => { throw new ApiError(0, 'No connection to Flavrly. Check the internet and try again.'); });
  if (!res.ok) throw new ApiError(res.status, res.status === 409 ? 'This order was not paid, so there is no bill.' : 'The invoice did not open. Try again.');
  const file = new File(Paths.cache, `flavrly-invoice-${o.code}.pdf`);
  file.create({ overwrite: true });
  file.write(new Uint8Array(await res.arrayBuffer()));
  return file.uri;
}
/** The ticket as the website prints it: with the paper and copies of the printer saved for this branch, if there is one. */
async function ticket(o: Order, kind: 'kot' | 'bill') {
  const { printers } = await api<{ printers: SavedPrinter[] }>('/api/admin/printers/available').catch(() => ({ printers: [] }));
  const html = await api<string>(`/api/admin/orders/${o.id}/${kind}?print=0${savedPaper(printers, o.branchId, kind)}`);
  return { html, ...pagePoints(html) };
}

/** `open(order)` shows what can be printed; nothing can while the order is unpaid. */
export function usePrint() {
  const { toast } = useFeedback();
  const [order, setOrder] = useState<Order | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function go(kind: Kind, share: boolean) {
    if (!order || busy) return;
    setBusy(`${kind}${share}`);
    try {
      if (kind === 'invoice') {
        const uri = await invoiceFile(order);
        try { await (share ? Sharing.shareAsync(uri, { mimeType: 'application/pdf' }) : Print.printAsync({ uri })); } finally { dropLater(uri); }
      } else {
        const page = await ticket(order, kind);
        if (share) {
          const { uri } = await Print.printToFileAsync(page);
          try { await Sharing.shareAsync(uri, { mimeType: 'application/pdf' }); } finally { dropLater(uri); }
        } else await Print.printAsync(page);
      }
    } catch (e) {
      setOrder(null); // a message is not seen behind an open sheet
      toast(e instanceof ApiError ? e.message : 'The phone could not print this. Try again.', 'danger');
    } finally { setBusy(null); }
  }

  const sheet = (
    <Sheet open={!!order} onClose={() => setOrder(null)} title={`Print order ${order?.code ?? ''}`} busy={!!busy}>
      {KINDS.map(({ kind, title, sub, icon }) => (
        <View key={kind}>
          <Row icon={icon} title={title} sub={sub} />
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button kind="soft" icon="print-outline" title="Print" style={{ flex: 1 }} busy={busy === `${kind}false`} disabled={!!busy} onPress={() => void go(kind, false)} />
            <Button kind="outline" icon="share-social-outline" title="Share" style={{ flex: 1 }} busy={busy === `${kind}true`} disabled={!!busy} onPress={() => void go(kind, true)} />
          </View>
        </View>
      ))}
      <Txt v="small" color="muted">Choose the printer and the paper size in the next window.</Txt>
    </Sheet>
  );
  return { open: setOrder, sheet, can: (o: Order) => !moneyNeverArrived(o) };
}
