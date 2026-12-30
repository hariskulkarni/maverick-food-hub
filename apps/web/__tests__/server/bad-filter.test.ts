import { expect, it } from 'vitest';
import { badFilter } from '@/server/http/bad-filter';

const at = (q: string) => badFilter(new URLSearchParams(q), ['from', 'to'], { status: { OPEN: 'OPEN', CLOSED: 'CLOSED' } })?.status ?? null;
it('refuses what the database would choke on, and nothing else', () => {
  expect(['', 'from=', 'from=2026-12-29', 'to=2026-12-29T10:00:00Z&status=OPEN', 'other=x'].map(at)).toEqual([null, null, null, null, null]);
  expect(['from=x', 'to=zz', 'status=open', 'status=toString'].map(at)).toEqual([400, 400, 400, 400]);
});
