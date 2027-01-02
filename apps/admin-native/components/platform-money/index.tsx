/** What the money screens of the platform share: one way to act on money, one list, one way to pick a restaurant. */
import { useRef, useState, type ReactElement, type ReactNode } from 'react';
import { RefreshControl, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { confirmIdentity } from '@/components/platform/hooks';
import { onQuickScroll, QUICK_SPACE } from '@/components/shell';
import { Button, Card, Row, SearchField, Sheet, Txt, useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { space, useTheme } from '@/lib/theme';
import { changed, type useLoad } from '@/lib/use-load';

type Question = Parameters<ReturnType<typeof useFeedback>['ask']>[0];
interface Act {
  /** Which button is busy. */
  id: string; path: string; method?: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Names the amount, the person and what follows. Left out only where the website does not ask either and no money moves. */
  ask?: Question; json?: unknown | ((reason: string) => unknown); done?: string;
}

/** Every money route is for super admins; the server says so too. */
export const useSuperAdmin = () => useSession().me?.role === 'SUPER_ADMIN';

/** Some routes answer a refusal as plain text. */
const said = (e: ApiError) => (typeof e.body === 'string' && e.body.trim() && e.body.length < 300 && !e.body.trimStart().startsWith('<') ? e.body : e.message);

/**
 * Who is there, then the question, then one call. Nothing is sent a second time by itself: after a lost answer the screen
 * loads again and says so, because the first call may have worked.
 */
export function useAct(reload: () => Promise<void>) {
  const { ask, toast } = useFeedback();
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const running = useRef(false); // two quick taps come before the next render

  async function act<T = unknown>(a: Act): Promise<T | null> {
    if (running.current) return null;
    running.current = true;
    setBusy(a.id);
    setProblem(null);
    try {
      let reason = '';
      if (a.ask) {
        const refused = await confirmIdentity(a.ask.title);
        if (refused !== null) { if (refused) { setProblem(refused); toast(refused, 'danger'); } return null; }
        const answer = await ask(a.ask);
        if (answer === null) return null;
        reason = answer;
      }
      let result: T;
      try {
        result = await api<T>(a.path, { method: a.method ?? 'POST', json: typeof a.json === 'function' ? (a.json as (r: string) => unknown)(reason) : a.json ?? {}, timeoutMs: 60_000 });
      } catch (e) {
        const x = e instanceof ApiError ? e : new ApiError(0, String(e));
        const unsure = x.status === 0 || x.status >= 500;
        setProblem(unsure ? 'We could not confirm this. It may have worked. Look at what is shown now before you try again.' : said(x));
        toast(unsure ? 'We could not confirm this.' : said(x), 'danger'); // the card above may be out of sight
        changed('money');
        await reload();
        return null;
      }
      if (a.done) toast(a.done);
      changed('money');
      await reload();
      return result ?? ({} as T);
    } finally { running.current = false; setBusy(null); }
  }
  const notice = problem ? <Card tone="danger"><Txt accessibilityLiveRegion="polite">{problem}</Txt></Card> : null;
  return { act, busy, notice };
}

/** Name on the left, figure on the right; the figure goes below when the letters are large. */
export function Line({ label, value, strong, color, raw }: { label: string; value: string; strong?: boolean; color?: 'danger' | 'warning' | 'success' | 'muted'; raw?: boolean }) {
  return (
    <View accessible style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }}>
      <Txt color={strong ? 'text' : 'muted'} v={strong ? 'strong' : 'body'} style={{ flexShrink: 1 }}>{label}</Txt>
      <Txt num v={strong ? 'strong' : 'body'} color={color} selectable translate={raw ? 'no' : undefined} style={{ flexShrink: 1, textAlign: 'right' }}>{value}</Txt>
    </View>
  );
}
export const Heading = ({ children }: { children: string }) => <Txt v="heading" accessibilityRole="header">{children}</Txt>;

type Load = Pick<ReturnType<typeof useLoad>, 'refreshing' | 'refresh'>;
export function MoneyList<T extends { id: string }>({ rows, load, header, footer, empty, children }: { rows: T[]; load: Load; header?: ReactElement | null; footer?: ReactElement | null; empty: ReactElement; children: (row: T) => ReactElement }) {
  const { c } = useTheme();
  return (
    <FlashList data={rows} keyExtractor={(r) => r.id} renderItem={({ item }) => children(item)} onScroll={onQuickScroll} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }} ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
      ListHeaderComponent={header ? <View style={{ gap: space.md, paddingBottom: space.md }}>{header}</View> : null} ListFooterComponent={footer ? <View style={{ paddingTop: space.md }}>{footer}</View> : null} ListEmptyComponent={empty}
      refreshControl={<RefreshControl refreshing={load.refreshing} onRefresh={load.refresh} colors={[c.primary]} progressBackgroundColor={c.card} />} />
  );
}

/** One of many, by name. `all` adds a first choice that means no filter. */
export function Pick({ label, value, items, onChange, all, icon = 'storefront' }: { label: string; value: string; items: { id: string; name: string; sub?: string }[]; onChange: (id: string) => void; all?: string; icon?: 'storefront' | 'bicycle' | 'card' }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const chosen = items.find((i) => i.id === value);
  const found = items.filter((i) => `${i.name} ${i.sub ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const pick = (id: string) => { onChange(id); setOpen(false); setQ(''); };
  return (
    <>
      <Card onPress={() => setOpen(true)} label={`${label}: ${chosen?.name ?? all ?? ''}`}>
        <Txt v="small" color="muted">{label}</Txt>
        <Txt v="strong" translate={chosen ? 'no' : undefined}>{chosen?.name ?? all ?? 'Choose'}</Txt>
      </Card>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        {items.length > 8 && <SearchField value={q} onChangeText={setQ} placeholder="Search by name" />}
        {all && !q ? <Row title={all} onPress={() => pick('')} /> : null}
        {found.slice(0, 40).map((i) => <Row key={i.id} raw icon={icon} tone={i.id === value ? 'primary' : 'neutral'} title={i.name} sub={i.sub} onPress={() => pick(i.id)} />)}
        {found.length > 40 && <Txt color="muted">{`${found.length - 40} more. Type a name to find them.`}</Txt>}
        {found.length === 0 && <Txt color="muted">Nothing found.</Txt>}
      </Sheet>
    </>
  );
}

/** A group of fields that opens when it is needed. */
export function Fold({ title, sub, open: first = false, children }: { title: string; sub?: string; open?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(first);
  return (
    <Card>
      <Row title={title} sub={sub} />
      <Button small kind="soft" icon={open ? 'chevron-up' : 'chevron-down'} title={open ? 'Hide' : 'Show'} onPress={() => setOpen(!open)} />
      {open ? <View style={{ gap: space.md }}>{children}</View> : null}
    </Card>
  );
}
