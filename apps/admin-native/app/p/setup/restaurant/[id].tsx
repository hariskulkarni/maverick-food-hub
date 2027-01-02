import { useState } from 'react';
import { Linking } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MediaField } from '@/components/content/media-field';
import { FormSheet, Note, Pick, Segments } from '@/components/menu/parts';
import { Head, PasswordField, useSteps } from '@/components/people/parts';
import { MIN_PASSWORD } from '@/components/people/rules';
import { restaurantLook } from '@/components/platform/rules';
import { LicenceFields } from '@/components/setup/licence-fields';
import type { BranchLicence, Groups, RestaurantSetup } from '@/components/setup/types';
import { Badge, Button, Card, Field, Row, Screen, Txt, useFeedback } from '@/components/ui';
import { API_BASE, ApiError } from '@/lib/api';
import { confirmOwner } from '@/lib/app-lock';
import { day } from '@/lib/format';
import { typedAmount } from '@/lib/menu-rules';
import { useSession } from '@/lib/session';
import { said, send } from '@/lib/setup';
import { addressProblem, changedOnly, dayText, emailProblem, licenceBody, licenceProblem, MAX_COMMISSION, typedAddress, type Licence } from '@/lib/setup-rules';
import { useLoad } from '@/lib/use-load';

type Open = 'names' | 'commission' | 'staff' | 'delete' | { branch: BranchLicence } | null;
const PROVIDER_STATE: Record<string, string> = { CONNECTED: 'Connected', DISCONNECTED: 'Not connected', FAILED: 'Problem' };

export default function RestaurantSetupPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { me } = useSession();
  const write = !!me?.can.includes('restaurants:write');
  const load = useLoad<RestaurantSetup>(write ? `/api/app/admin/platform/restaurants/${id}` : null);
  const groups = useLoad<Groups>(write ? '/api/platform/restaurants/groups' : null);
  const steps = useSteps(() => Promise.all([load.reload(), groups.reload()]));
  const [open, setOpen] = useState<Open>(null);
  const r = load.data?.restaurant;
  if (!write) return <Screen title="Restaurant" back><Note>Only a super admin can change this.</Note></Screen>;

  const setGroup = async (parentId: string | null) => {
    const name = groups.data?.eligibleParents.find((p) => p.id === parentId)?.name;
    if ((await steps.ask({ title: name ? `Put it in the group of ${name}?` : 'Take it out of its group?', body: name ? 'The owner of the main restaurant can then manage this one too.' : 'The owner of the main restaurant can no longer manage this one.', yes: name ? 'Put it in the group' : 'Take it out', danger: !name })) === null) return;
    if (await steps.run('group', () => send(`/api/platform/restaurants/${id}/parent`, { method: 'PUT', json: { parentId } }))) steps.toast('Saved');
  };
  const url = r ? `${API_BASE}/r/${r.slug}` : '';
  const close = () => setOpen(null);
  const saved = (text: string) => { close(); steps.toast(text); void load.reload(); };
  return (
    <Screen title={r?.name ?? 'Restaurant'} sub={r ? restaurantLook(r).label : undefined} back load={load}>
      {r && load.data && (
        <>
          <Card>
            <Head>Name and web address</Head>
            <Row raw title={r.name} sub={r.cuisine ?? undefined} />
            {r.tagline ? <Txt translate="no">{r.tagline}</Txt> : null}
            <Txt color="muted" translate="no" selectable>{`/r/${r.slug}`}</Txt>
            <Button kind="soft" icon="create-outline" title="Change" disabled={!!r.deletedAt} onPress={() => setOpen('names')} />
            {r.status === 'ACTIVE' && !r.deletedAt && <Button kind="outline" icon="open-outline" title="See it as a customer" onPress={() => void Linking.openURL(url).catch(() => steps.toast('The phone could not open it.', 'danger'))} />}
            <Button kind="outline" icon="qr-code-outline" title="QR codes" onPress={() => router.push(`/p/reports/qr/${r.id}`)} />
          </Card>
          <Card>
            <Head>Commission</Head>
            <Txt v="title" num>{`${Number(r.commissionPct)}%`}</Txt>
            <Button kind="soft" icon="create-outline" title="Change the commission" onPress={() => setOpen('commission')} />
          </Card>
          <Card>
            <Head>Group</Head>
            {r.children.length > 0 ? <Txt>{`This is a main restaurant with ${r.children.length} outlets. It cannot go under another one.`}</Txt> : (
              <Pick label="Main restaurant" value={r.parentId ?? 'none'} disabled={!groups.data || steps.busy === 'group'} onChange={(v) => { const to = v === 'none' ? null : v; if (to !== r.parentId) void setGroup(to); }}
                options={[{ id: 'none', label: 'Not in a group' }, ...(r.parent && !groups.data?.eligibleParents.some((p) => p.id === r.parent!.id) ? [{ id: r.parent.id, label: r.parent.name, raw: true }] : []), ...(groups.data?.eligibleParents ?? []).filter((p) => p.id !== r.id).map((p) => ({ id: p.id, label: p.name, raw: true, sub: `/r/${p.slug}` }))]} />
            )}
            {groups.error && !groups.data ? <Txt v="small" color="danger">{groups.error.message}</Txt> : null}
          </Card>
          <Card>
            <Head>Food licences (FSSAI)</Head>
            {r.branches.map((b) => (
              <Row key={b.id} raw title={b.name} sub={b.fssaiIssue ?? (b.fssaiExpiresOn ? `Valid until ${day(b.fssaiExpiresOn)}` : 'No end date')} icon={b.fssaiIssue ? 'alert-circle' : 'shield-checkmark'} tone={b.fssaiIssue ? 'danger' : 'success'} onPress={() => setOpen({ branch: b })} />
            ))}
            {r.branches.length === 0 && <Txt color="muted">No branch yet.</Txt>}
          </Card>
          <Card>
            <Head>Team</Head>
            {r.members.map((m) => <Row key={m.user.id} raw title={m.user.name ?? m.user.email ?? '—'} sub={m.user.name && m.user.email ? m.user.email : undefined} right={<Badge text={m.user.role === 'KITCHEN' ? 'Kitchen' : 'Admin'} />} />)}
            <Button kind="soft" icon="person-add-outline" title="Add a person" disabled={!!r.deletedAt} onPress={() => setOpen('staff')} />
          </Card>
          {r.integrations.length > 0 && (
            <Card>
              <Head>Connected services</Head>
              {r.integrations.map((i) => <Row key={i.provider} raw title={i.provider} sub={i.lastTestedAt ? `Last tested ${day(i.lastTestedAt)}` : undefined} right={<Badge text={PROVIDER_STATE[i.status] ?? i.status} tone={i.status === 'CONNECTED' ? 'success' : i.status === 'FAILED' ? 'danger' : 'neutral'} />} />)}
            </Card>
          )}
          {r.deletedAt && (
            <Card tone="danger">
              <Head>Delete for good</Head>
              {load.data.hasMoneyRecords ? <Txt>It cannot be deleted for good, because its payment records must be kept. It stays archived and hidden.</Txt>
                : <><Txt>It is archived. Deleting it for good removes its branches, menu, orders and bookings. This cannot be undone.</Txt><Button kind="danger" icon="trash" title="Delete for good" onPress={() => setOpen('delete')} /></>}
            </Card>
          )}
          {open === 'names' && <NamesSheet r={r} onClose={close} onSaved={() => saved('Saved')} />}
          {open === 'commission' && <CommissionSheet r={r} onClose={close} onSaved={() => saved('Commission saved')} />}
          {open === 'staff' && <StaffSheet r={r} onClose={close} onSaved={() => saved('The person can sign in now')} />}
          {open === 'delete' && <DeleteSheet r={r} onClose={close} onDone={() => { steps.toast('Deleted for good'); router.dismissTo('/p/setup'); }} />}
          {open && typeof open === 'object' && <LicenceSheet restaurantId={r.id} b={open.branch} onClose={close} onSaved={() => saved('Licence saved')} />}
        </>
      )}
    </Screen>
  );
}

type R = RestaurantSetup['restaurant'];
/** What a sheet needs to save: `run` shows the refusal in the sheet, and `sure` asks the lock and then the question. */
function useSave(onSaved: () => void) {
  const { ask } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (call: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await call(); onSaved(); } catch (e) { setError(e instanceof ApiError && e.offline ? 'No answer came back. Close this and look at what is saved before you try again.' : said(e)); } finally { setBusy(false); }
  };
  const sure = async (q: Parameters<typeof ask>[0]) => {
    const no = await confirmOwner(q.title);
    if (no !== null) { setError(no || null); return false; }
    return (await ask(q)) !== null;
  };
  return { busy, error, run, sure, ask };
}

function NamesSheet({ r, onClose, onSaved }: { r: R; onClose: () => void; onSaved: () => void }) {
  const before = { name: r.name, tagline: r.tagline ?? '', cuisine: r.cuisine ?? '', slug: r.slug };
  const [x, setX] = useState(before);
  const s = useSave(onSaved);
  const change = changedOnly(before, x);
  // An old address may have hyphens. It stays until somebody types a new one.
  const wrong = change.slug !== undefined ? addressProblem(x.slug) : null;
  const save = async () => {
    if (change.slug !== undefined && !(await s.sure({ title: `Change the web address to /r/${x.slug}?`, body: `The old address /r/${r.slug} stops working. Links that people saved and printed QR codes with the old address no longer open the restaurant.`, yes: 'Change the address', danger: true }))) return;
    await s.run(() => send(`/api/platform/restaurants/${r.id}`, { method: 'PATCH', json: change }));
  };
  return (
    <FormSheet open title="Name and web address" dirty={Object.keys(change).length > 0} busy={s.busy} error={s.error} canSave={Object.keys(change).length > 0 && !!x.name.trim() && !wrong} onSave={() => void save()} onClose={onClose}>
      <Field label="Name of the restaurant" value={x.name} maxLength={120} onChangeText={(name) => setX({ ...x, name })} />
      <Field label="Short line under the name" value={x.tagline} maxLength={240} onChangeText={(tagline) => setX({ ...x, tagline })} />
      <Field label="Kind of food" value={x.cuisine} maxLength={60} onChangeText={(cuisine) => setX({ ...x, cuisine })} />
      <Field label="Web address" hint={`flavrly.in/r/${x.slug}`} error={wrong} value={x.slug} autoCapitalize="none" autoCorrect={false} onChangeText={(v) => setX({ ...x, slug: typedAddress(v) })} />
    </FormSheet>
  );
}

function CommissionSheet({ r, onClose, onSaved }: { r: R; onClose: () => void; onSaved: () => void }) {
  const now = Number(r.commissionPct);
  const [text, setText] = useState(String(now));
  const s = useSave(onSaved);
  const pct = text.trim() === '' ? NaN : Number(text);
  const ok = pct >= 0 && pct <= MAX_COMMISSION && pct !== now;
  const save = async () => {
    if (!(await s.sure({ title: `Change the commission of ${r.name}?`, body: `From ${now}% to ${pct}%. It counts for new orders.`, yes: `Set it to ${pct}%` }))) return;
    await s.run(() => send(`/api/platform/restaurants/${r.id}`, { method: 'PATCH', json: { commissionPct: pct } }));
  };
  return (
    <FormSheet open title="Commission" dirty={pct !== now} busy={s.busy} error={s.error} canSave={ok} onSave={() => void save()} onClose={onClose}>
      <Field label="Commission in %" hint="What Flavrly keeps of each order. 0 to 50." value={text} keyboardType="decimal-pad" maxLength={5} onChangeText={(v) => setText(typedAmount(v))} error={pct > MAX_COMMISSION && pct !== now ? `The commission is 0 to ${MAX_COMMISSION}%.` : null} />
    </FormSheet>
  );
}

function StaffSheet({ r, onClose, onSaved }: { r: R; onClose: () => void; onSaved: () => void }) {
  const [x, setX] = useState({ name: '', email: '', role: 'KITCHEN' as 'ADMIN' | 'KITCHEN' });
  const [password, setPassword] = useState('');
  const s = useSave(() => { setPassword(''); onSaved(); });
  const save = async () => {
    const email = x.email.trim().toLowerCase();
    if (!(await s.sure({ title: `Add ${x.name.trim()}?`, body: `${email} can then sign in to ${r.name} as ${x.role === 'ADMIN' ? 'admin, and change its menu, prices and settings' : 'kitchen'}.`, yes: 'Add this person' }))) return;
    await s.run(() => send(`/api/platform/restaurants/${r.id}/staff`, { json: { name: x.name.trim(), email, role: x.role, password } }));
  };
  return (
    <FormSheet open title="Add a person" save="Add this person" dirty={!!(x.name || x.email || password)} busy={s.busy} error={s.error} canSave={!!x.name.trim() && !emailProblem(x.email) && password.length >= MIN_PASSWORD} onSave={() => void save()} onClose={onClose}>
      <Segments label="Works as" value={x.role} onChange={(role) => setX({ ...x, role })} options={[{ id: 'KITCHEN', label: 'Kitchen' }, { id: 'ADMIN', label: 'Admin' }]} />
      <Field label="Name" value={x.name} maxLength={120} onChangeText={(name) => setX({ ...x, name })} />
      <Field label="Email" value={x.email} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={160} onChangeText={(email) => setX({ ...x, email })} />
      <PasswordField label="First password" value={password} onChange={setPassword} hint={`At least ${MIN_PASSWORD} characters. Tell it to the person: they choose their own at the first sign-in.`} />
    </FormSheet>
  );
}

function LicenceSheet({ restaurantId, b, onClose, onSaved }: { restaurantId: string; b: BranchLicence; onClose: () => void; onSaved: () => void }) {
  const before: Licence = { number: b.fssaiLicenseNumber ?? '', until: dayText(b.fssaiExpiresOn), noEnd: !b.fssaiExpiresOn && !!b.fssaiCheckedOn, checked: dayText(b.fssaiCheckedOn) };
  const [l, setL] = useState(before);
  const [photo, setPhoto] = useState(b.fssaiLicenseImageUrl ?? '');
  const [uploading, setUploading] = useState(false);
  const s = useSave(onSaved);
  const dirty = JSON.stringify(l) !== JSON.stringify(before) || photo !== (b.fssaiLicenseImageUrl ?? '');
  const wrong = licenceProblem(l);
  const save = () => s.run(() => send(`/api/platform/restaurants/${restaurantId}/fssai`, { json: { branchId: b.id, ...licenceBody(l), ...(photo !== (b.fssaiLicenseImageUrl ?? '') ? { imageUrl: photo || null } : {}) } }));
  return (
    <FormSheet open title="Food licence (FSSAI)" dirty={dirty} busy={s.busy || uploading} error={s.error ?? (dirty ? wrong : null)} canSave={dirty && !wrong} onSave={() => void save()} onClose={onClose}>
      <Txt v="strong" translate="no">{b.name}</Txt>
      {/* A new number was not checked yet. */}
      <LicenceFields value={l} onChange={(next) => setL(next.number !== l.number ? { ...next, checked: '' } : next)} />
      <MediaField label="Photo of the licence" folder="food-licenses" value={photo} onChange={setPhoto} onBusy={setUploading} />
    </FormSheet>
  );
}

function DeleteSheet({ r, onClose, onDone }: { r: R; onClose: () => void; onDone: () => void }) {
  const [typed, setTyped] = useState('');
  const s = useSave(onDone);
  const go = async () => {
    if (!(await s.sure({ title: `Delete ${r.name} for good?`, body: 'Its branches, menu, orders, bookings and logins of the restaurant are removed. Nobody can bring them back.', yes: 'Delete for good', danger: true }))) return;
    await s.run(async () => {
      try { await send(`/api/platform/restaurants/${r.id}`, { method: 'DELETE', timeoutMs: 60_000 }); } catch (e) {
        const b = (e instanceof ApiError && e.body && typeof e.body === 'object' ? e.body : {}) as { error?: string; orderCount?: number };
        if (b.error === 'has_financial_history') throw new ApiError(409, 'It cannot be deleted for good, because its payment records must be kept. It stays archived and hidden.');
        if (b.error !== 'has_orders') throw e;
        const yes = await s.ask({ title: `It has ${b.orderCount ?? 0} orders`, body: 'They are deleted with it, also from the order history of the customers.', yes: 'Delete it with its orders', danger: true });
        if (yes === null) throw new ApiError(409, 'Nothing was deleted.');
        await send(`/api/platform/restaurants/${r.id}?force=1`, { method: 'DELETE', timeoutMs: 60_000 });
      }
    });
  };
  return (
    <FormSheet open title="Delete for good" save="Delete for good" dirty={false} busy={s.busy} error={s.error} canSave={typed.trim() === r.name.trim()} onSave={() => void go()} onClose={onClose}>
      <Txt>Type the name of the restaurant to go on.</Txt>
      <Txt v="strong" translate="no">{r.name}</Txt>
      <Field label="Name of the restaurant" value={typed} autoCorrect={false} onChangeText={setTyped} />
    </FormSheet>
  );
}
