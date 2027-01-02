import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Note, useUnsaved } from '@/components/menu/parts';
import { Head, ShownOnce } from '@/components/people/parts';
import { PlacePicker } from '@/components/setup/place-picker';
import { WizardStep } from '@/components/setup/wizard-steps';
import { Badge, Button, Card, Screen, Skeleton, Txt, useFeedback } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { confirmOwner } from '@/lib/app-lock';
import { useSession } from '@/lib/session';
import { dropDraft, firstPassword, keepDraft, readDraft, send } from '@/lib/setup';
import { allProblems, newDraft, newRestaurantBody, stepProblems, STEPS, type Draft } from '@/lib/setup-rules';
import { radius, space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

let made = 0;
const newKey = () => `${Date.now().toString(36)}${(made++).toString(36)}`;
type Login = { email: string; tempPassword: string };
interface Done { restaurantId: string; slug: string; adminCredentials: Login; kitchenCredentials: Login[]; riderCount: number }

export default function NewRestaurant() {
  const { me } = useSession();
  const [done, setDone] = useState<Done | null>(null);
  const [round, setRound] = useState(0);
  if (!me?.can.includes('restaurants:write')) return <Screen title="New restaurant" back><Note>Only a super admin can add a restaurant.</Note></Screen>;
  return done ? <Made done={done} onAgain={() => { setDone(null); setRound(round + 1); }} /> : <Wizard key={round} user={me.id} onDone={setDone} />;
}

function Wizard({ user, onDone }: { user: string; onDone: (d: Done) => void }) {
  const router = useRouter();
  const { c } = useTheme();
  const { ask, toast } = useFeedback();
  const [kept] = useState(() => readDraft(user));
  const [d, setDraft] = useState<Draft>(() => kept ?? newDraft(newKey));
  const [touched, setTouched] = useState(false);
  const [fromBefore, setFromBefore] = useState(!!kept);
  const [tried, setTried] = useState(false);
  const [map, setMap] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  /** Made once, and only in memory: a second try after a lost answer must send the same ones. */
  const [passwords, setPasswords] = useState<Record<string, string>>({});
  const [noAnswer, setNoAnswer] = useState(false);

  // shortcut: writes the whole draft on every change; it is about 2 KB.
  useEffect(() => { if (touched && !keepDraft(user, d)) console.warn('draft not kept'); }, [user, d, touched]);

  const set = (change: Partial<Draft>) => { setTouched(true); setDraft((x) => ({ ...x, ...change })); };
  const goTo = (step: number) => { setTried(false); set({ step }); };
  const last = d.step === STEPS.length - 1;
  const problems = last ? allProblems(d) : stepProblems(d, d.step).map((text) => ({ step: d.step, text }));
  useUnsaved(false, map ? () => setMap(false) : busy ? () => {} : d.step > 0 ? () => goTo(d.step - 1) : null);

  const startAgain = async () => {
    if ((await ask({ title: 'Delete what you typed?', body: 'The form starts empty again.', yes: 'Delete it', danger: true })) === null) return;
    dropDraft(user);
    setTouched(false); setFromBefore(false); setTried(false); setNoAnswer(false); setPasswords({});
    setDraft(newDraft(newKey));
  };
  const next = async () => {
    setTried(true);
    if (problems.length) return toast('Something is still missing here.', 'danger');
    if (!last) return goTo(d.step + 1);
    const no = await confirmOwner(`Add ${d.name.trim()}`);
    if (no !== null) { if (no) toast(no, 'danger'); return; }
    if ((await ask({ title: `Add ${d.name.trim()}?`, body: `This makes the restaurant and ${d.staff.length} logins. Customers do not see it yet: Go live is a step of its own.`, yes: 'Add the restaurant' })) === null) return;
    setBusy(true);
    try {
      const all = { ...passwords };
      for (const s of d.staff) all[s.key] ??= firstPassword();
      setPasswords(all);
      const r = await send<Done>('/api/platform/restaurants/wizard', { json: newRestaurantBody(d, (key) => all[key]!), timeoutMs: 60_000 });
      dropDraft(user);
      onDone(r);
    } catch (e) {
      if (!(e instanceof ApiError)) { toast('This phone cannot make a safe password. Update the app.', 'danger'); return; }
      if (e.offline || e.status >= 500) { setNoAnswer(true); return; }
      const b = (e.body && typeof e.body === 'object' ? e.body : {}) as { error?: string; existingRestaurantId?: string; emails?: string[]; phones?: string[] };
      if (b.error === 'DUPLICATE_RESTAURANT' && b.existingRestaurantId) {
        if ((await ask({ title: 'This restaurant is already here', body: `${d.name.trim()} with the same owner exists already. To add another outlet, give it a different name.`, yes: 'Open the one we have', no: 'Change the name' })) !== null) router.push(`/p/restaurants/${b.existingRestaurantId}`);
        else goTo(0);
        return;
      }
      toast([e.message, ...(b.emails ?? []), ...(b.phones ?? [])].join(' '), 'danger');
    } finally { setBusy(false); }
  };

  if (map) {
    const { lat, lng } = d.branch;
    return <PlacePicker start={lat !== null && lng !== null ? { lat, lng } : null} onClose={() => setMap(false)} onPick={(p) => { set({ branch: { ...d.branch, ...p } }); setMap(false); }} />;
  }
  return (
    <Screen key={d.step} title="New restaurant" sub={`Step ${d.step + 1} of ${STEPS.length}: ${STEPS[d.step]}`} back
      top={<View accessible accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: STEPS.length, now: d.step + 1 }} style={{ flexDirection: 'row', gap: space.xs, paddingHorizontal: space.lg }}>{STEPS.map((s, i) => <View key={s} style={{ flex: 1, height: 5, borderRadius: radius.pill, backgroundColor: i <= d.step ? c.primary : c.border }} />)}</View>}
      footer={<Button title={last ? 'Add the restaurant' : 'Next'} icon={last ? 'checkmark' : 'arrow-forward'} busy={busy || uploading} onPress={() => void next()} />}>
      {fromBefore && (
        <Card tone="info">
          <Txt>We kept what you typed before. Go on, or start again.</Txt>
          <Button small kind="outline" icon="refresh" title="Start again" onPress={() => void startAgain()} style={{ minHeight: 48 }} />
        </Card>
      )}
      {noAnswer && (
        <Card tone="warning">
          <Txt v="strong">No answer came back</Txt>
          <Txt>The restaurant may be there already. Look for it in Restaurants before you try again. If it is there, these are its first passwords.</Txt>
          <Button small kind="outline" icon="storefront-outline" title="Look in Restaurants" onPress={() => router.push('/p/restaurants')} style={{ minHeight: 48 }} />
        </Card>
      )}
      {noAnswer && d.staff.map((s) => passwords[s.key] ? <ShownOnce key={s.key} title={s.email} body={s.role === 'ADMIN' ? 'Admin login' : 'Kitchen login'} value={passwords[s.key]!} /> : null)}
      {tried && problems.length > 0 && (
        <Card tone="danger">
          <Txt v="strong" color="danger" accessibilityLiveRegion="polite">Still missing</Txt>
          {problems.map((p) => <Txt key={p.step + p.text} onPress={last && p.step !== d.step ? () => goTo(p.step) : undefined}>{p.text}</Txt>)}
        </Card>
      )}
      <WizardStep d={d} set={set} newKey={newKey} onBusy={setUploading} openMap={() => setMap(true)} goTo={goTo} />
    </Screen>
  );
}

function Made({ done, onAgain }: { done: Done; onAgain: () => void }) {
  const router = useRouter();
  const { ask } = useFeedback();
  const load = useLoad<{ readiness: { ready: boolean; checks: { key: string; label: string; detail: string; required: boolean; ok: boolean }[] } }>(`/api/admin/onboarding?restaurantId=${done.restaurantId}`);
  const [gone, setGone] = useState<string[]>([]);
  const logins = [{ ...done.adminCredentials, kind: 'Admin login' }, ...done.kitchenCredentials.map((k) => ({ ...k, kind: 'Kitchen login' }))];
  const open = logins.some((l) => !gone.includes(l.email));
  const failing = load.data?.readiness.checks.filter((x) => !x.ok) ?? [];
  const handedOver = async () => !open || (await ask({ title: 'Did you hand over the passwords?', body: 'They are shown only now. Later you can only set new ones.', yes: 'Yes, hide them', no: 'Stay here' })) !== null;
  const leaving = useUnsaved(false, open ? () => void handedOver().then((yes) => { if (yes) setGone(logins.map((l) => l.email)); }) : null);
  return (
    <Screen title="Restaurant added" footer={<><Button icon="storefront" title="Open the restaurant" onPress={() => void handedOver().then((yes) => { if (yes) leaving(() => router.replace(`/p/restaurants/${done.restaurantId}`)); })} /><Button kind="outline" icon="add" title="Add another one" onPress={() => void handedOver().then((yes) => { if (yes) onAgain(); })} /></>}>
      <Card tone="success"><Txt v="strong">It is made, and approved.</Txt><Txt>Customers see it only after Go live, on its page.</Txt><Txt v="small" translate="no">{`/r/${done.slug}`}</Txt></Card>
      {logins.filter((l) => !gone.includes(l.email)).map((l) => <ShownOnce key={l.email} title={l.email} body={l.kind} value={l.tempPassword} onDone={() => setGone([...gone, l.email])} />)}
      <Card>
        <Head>Before it can go live</Head>
        {load.loading ? <Skeleton count={1} /> : load.error && !load.data ? <Txt color="danger">{load.error.message}</Txt>
          : failing.length === 0 ? <Badge text="Everything is ready" tone="success" icon="checkmark-circle" />
            : failing.map((x) => <View key={x.key} style={{ gap: 2 }}><Badge text={x.required ? 'Missing' : 'Optional'} tone={x.required ? 'warning' : 'neutral'} /><Txt v="strong">{x.label}</Txt><Txt v="small" color="muted">{x.detail}</Txt></View>)}
      </Card>
    </Screen>
  );
}
