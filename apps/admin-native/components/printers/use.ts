import { useLocalSearchParams } from 'expo-router';
import * as Device from 'expo-device';
import * as SecureStore from 'expo-secure-store';
import { useTaking } from '@/components/phone/use';
import { api } from '@/lib/api';
import type { PrinterList } from '@/lib/printers';
import { useLoad } from '@/lib/use-load';

const PRINTERS = '/api/admin/printers';
const KEY = 'printer-phone';
let phone: string | null = null;
/** A name for this phone that means nothing outside Flavrly: a printer of the print window belongs to one phone. */
export function thisPhone(): string {
  phone ??= SecureStore.getItem(KEY);
  if (!phone) {
    phone = `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    SecureStore.setItem(KEY, phone);
  }
  return phone;
}
export const thisPhoneIs = () => ({ deviceId: thisPhone(), deviceName: `${Device.modelName ?? 'Android phone'}, Flavrly Admin`.slice(0, 80) });

/** The printers of the open restaurant, or for an admin assistant of the one in the address (`r`). */
export function usePrinters(everyMs = 30_000) {
  const taking = useTaking();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const load = useLoad<PrinterList>(taking.place ? `${PRINTERS}?restaurantId=${taking.place.id}` : null, { everyMs });
  return { ...taking, root: taking.assistant ? '/p/printers' as const : '/r/printers' as const, load: taking.place ? load : taking.load, list: load.data, reload: load.reload, printer: load.data?.printers.find((p) => p.id === id) };
}
export const printerSend = <T>(path: string, method: 'POST' | 'PATCH' | 'DELETE', json?: object) => api<T>(`${PRINTERS}${path}`, { method, json });
