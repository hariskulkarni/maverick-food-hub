import { useEffect, useMemo, useState } from 'react';
import { useDebounced } from '@/components/platform/hooks';
import { api } from '@/lib/api';
import { saidBy } from '@/lib/menu';
import type { Promotions } from '@/lib/offers';
import { useSession } from '@/lib/session';
import { useLoad } from '@/lib/use-load';
import type { PickDish } from './dish-picker';

/** Every promotion of the open restaurant. All screens of the area share one answer, so each opens at once. */
export function usePromotions() {
  const id = useSession().me?.activeRestaurantId;
  // `restaurant` is not read by the server: it keeps the kept answers of two restaurants apart.
  return useLoad<Promotions>(id ? `/api/app/admin/offers?restaurant=${id}` : null);
}

/** Dishes and categories of one branch, or of all: then each says its branch. */
export function useChoices(p: Promotions, branchId?: string | null) {
  return useMemo(() => {
    const many = !branchId && p.branches.length > 1;
    const branch = new Map(p.branches.map((b) => [b.id, b.name]));
    return {
      dishes: p.dishes.filter((d) => !branchId || d.branchId === branchId).map((d): PickDish => ({ ...d, note: many ? branch.get(d.branchId) : undefined })),
      categories: p.categories.filter((c) => !branchId || c.branchId === branchId).map((c) => ({ id: c.id, name: many ? `${c.name} (${branch.get(c.branchId) ?? ''})` : c.name })),
    };
  }, [p, branchId]);
}

/** The server's own calculation of something that is not saved yet, a moment after the last change. Undefined while it runs. */
export function usePreview<T>(path: string, body: unknown): { data?: T; error?: string } | undefined {
  const now = JSON.stringify(body);
  const key = useDebounced(now, 400);
  const [answer, set] = useState<{ key: string; data?: T; error?: string }>();
  useEffect(() => {
    if (key === 'null') return;
    const ctl = new AbortController();
    api<T>(path, { json: JSON.parse(key) as unknown, signal: ctl.signal })
      .then((data) => set({ key, data }), (e) => { if (!ctl.signal.aborted) set({ key, error: saidBy(e) }); });
    return () => ctl.abort();
  }, [path, key]);
  return answer?.key === now ? answer : undefined;
}
