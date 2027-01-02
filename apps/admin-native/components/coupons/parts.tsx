/** What the coupon and reward screens share: the list around FlashList, a form's memory, and doing one thing at a time. */
import { useState, type ReactElement, type ReactNode } from 'react';
import { RefreshControl, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { useUnsaved } from '@/components/menu/parts';
import { Screen, Txt, useFeedback } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { saidBy } from '@/lib/menu';
import { radius, space, useTheme } from '@/lib/theme';
import type { useLoad } from '@/lib/use-load';

export function ListScreen<T extends { id: string }>({ title, sub, load, top, header, footer, rows, empty, render }: {
  title: string; sub?: string; load: Omit<ReturnType<typeof useLoad>, 'mutate'>; top?: ReactNode; header?: ReactElement | null; footer?: ReactNode; rows: T[]; empty: ReactElement; render: (row: T) => ReactElement;
}) {
  const { c } = useTheme();
  return (
    <Screen title={title} sub={sub} back load={load} scroll={false} top={top} footer={footer}>
      <FlashList data={rows} keyExtractor={(r) => r.id} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: footer ? space.xxl : QUICK_SPACE }}
        refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />}
        ItemSeparatorComponent={Gap} ListHeaderComponent={header ? <View style={{ gap: space.md, paddingBottom: space.md }}>{header}</View> : null} ListEmptyComponent={empty} renderItem={({ item }) => render(item)} />
    </Screen>
  );
}
const Gap = () => <View style={{ height: space.md }} />;

/** Name on the left, value on the right; the value goes below when it is long. */
export function Line({ label, value, raw }: { label: string; value: string; raw?: boolean }) {
  return (
    <View accessible style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }}>
      <Txt v="small" color="muted">{label}</Txt>
      <Txt v="small" num translate={raw ? 'no' : undefined} style={{ flexShrink: 1 }}>{value}</Txt>
    </View>
  );
}

/** How full something is, 0 to 1. The number stands beside it in words. */
export function Bar({ part, done }: { part: number; done?: boolean }) {
  const { c } = useTheme();
  return <View importantForAccessibility="no-hide-descendants" style={{ height: 6, borderRadius: radius.pill, backgroundColor: c.sunken, overflow: 'hidden' }}><View style={{ height: 6, width: `${Math.min(1, Math.max(0, part)) * 100}%`, backgroundColor: done ? c.success : c.primary }} /></View>;
}

export const Tiles = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>{children}</View>;
export const Heading = ({ children }: { children: ReactNode }) => <Txt v="heading" accessibilityRole="header">{children}</Txt>;

/** The server's own words. Some of these routes answer with plain text, which `api` does not read. */
const said = (e: unknown) => (e instanceof ApiError && typeof e.body === 'string' && /^[^<{]*\s[^<{]*$/.test(e.body) && e.body.length < 200 ? e.body : saidBy(e));

/** One change at a time. `making`: after a lost answer the new thing may exist already, so nobody should just press again. */
export function useRun() {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState<string | null>(null);
  async function run(key: string, work: () => Promise<unknown>, making = false): Promise<boolean> {
    setBusy(key);
    try { await work(); return true; } catch (e) {
      toast(making && e instanceof ApiError && (e.offline || e.status >= 500) ? 'No answer from Flavrly. Look in the list first, it may be saved already.' : said(e), 'danger');
      return false;
    } finally { setBusy(null); }
  }
  return { busy, run };
}

/** The typed values of a form, its mistakes after the first try to save, and the question before leaving. */
export function useForm<D extends object>(first: D, check: (d: D) => Record<string, string>) {
  const { toast } = useFeedback();
  const [start] = useState(first);
  const [d, set] = useState(first);
  const [tried, setTried] = useState(false);
  const errors = check(d);
  const dirty = JSON.stringify(d) !== JSON.stringify(start);
  const leave = useUnsaved(dirty);
  const ok = () => {
    setTried(true);
    const wrong = Object.values(errors)[0];
    if (wrong) toast(wrong, 'danger');
    return !wrong;
  };
  return { d, dirty, leave, ok, put: (change: Partial<D>) => set((x) => ({ ...x, ...change })), err: (key: string) => (tried ? errors[key] : undefined) };
}
