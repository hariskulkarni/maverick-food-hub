import { useLoad } from '@/lib/use-load';
import type { Pg } from '@/lib/money';

/** The Flavrly PG screens read one answer of the server; the last one is kept, so each opens at once. */
export const usePg = (query = '') => useLoad<Pg>(`/api/app/admin/money/pg${query}`, { everyMs: 30_000, on: 'money' });
