/** The kitchen ticket (KOT): the server's own page, sent to the Android print service. */
import * as Print from 'expo-print';
import { api } from './api';
import { pagePoints, savedPaper, type SavedPrinter } from './receipts';

/** With the paper and copies of the printer saved for this branch, if there is one. */
export async function printTicket(o: { id: string; branchId: string }) {
  const { printers } = await api<{ printers: SavedPrinter[] }>('/api/admin/printers/available').catch(() => ({ printers: [] }));
  const html = await api<string>(`/api/admin/orders/${o.id}/kot?print=0${savedPaper(printers, o.branchId)}`);
  await Print.printAsync({ html, ...pagePoints(html) });
}
