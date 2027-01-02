import { useRouter } from 'expo-router';
import { Badges, Tiles, useRun } from '@/components/fleet/parts';
import { NumberCard } from '@/components/fleet/settings';
import { saidBy } from '@/components/riders/parts';
import { Badge, Card, Row, Screen, StatTile, Toggle, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { confirmOwner } from '@/lib/app-lock';
import { KYC_TYPE } from '@/lib/fleet';
import { money } from '@/lib/format';
import { t } from '@/lib/i18n';
import { useLoad } from '@/lib/use-load';

interface Settings { kycGate: boolean; maxActiveOrders: number; codLimit: number; dailyGoal: number; weeklyGoal: number; rainMode: boolean; referralBonus: number; trainingShiftGate: boolean }
interface Impact { activeRiders: number; onlineRiders: number; kyc: { blocked: number; blockedOnline: number; byType: Record<string, number> }; training: { blocked: number; blockedOnline: number } }
type Gate = 'kycGate' | 'trainingShiftGate';
const IMPACT = '/api/platform/rider-settings/impact';

const WHAT: Record<Gate, { name: string; on: string; off: string }> = {
  kycGate: { name: 'Document check', on: 'Riders without approved documents stop getting new orders at once, and cannot go online until their documents are approved.', off: 'Riders without approved and valid documents can go online and take orders again.' },
  trainingShiftGate: { name: 'Safety training check', on: 'Riders who miss a required safety training are stopped the next time they want to go online.', off: 'Riders can go online without the required safety training.' },
};

export default function RiderSettings() {
  const router = useRouter();
  const { ask, toast } = useFeedback();
  const { busy, run } = useRun();
  const load = useLoad<Settings>('/api/platform/rider-settings');
  const counts = useLoad<Impact>(IMPACT);
  const s = load.data;
  const n = counts.data;

  const save = async (key: string, json: Partial<Settings>, done: string) => {
    await run(key, async () => { const now = await api<Settings>('/api/platform/rider-settings', { method: 'PATCH', json }); load.mutate(() => now); return done; });
    void load.reload();
    void counts.reload();
  };
  const sure = async (title: string) => {
    const no = await confirmOwner(title);
    if (no) toast(no, 'danger');
    return no === null;
  };
  /** The question carries counts of this moment, not those of when the screen opened. */
  const gate = async (key: Gate, on: boolean) => {
    let now: Impact;
    try { now = await api<Impact>(IMPACT); } catch (e) { toast(saidBy(e), 'danger'); return; }
    const who = key === 'kycGate' ? now.kyc : now.training;
    const w = WHAT[key];
    const yes = await ask({ title: on ? `Turn on: ${w.name}?` : `Turn off: ${w.name}?`, body: `${w[on ? 'on' : 'off']}\n\n${who.blocked} of ${now.activeRiders} active riders are affected, ${who.blockedOnline} of them are online now.`, yes: on ? 'Turn on' : 'Turn off', danger: true });
    if (yes === null || !(await sure('Change a rule for all riders'))) return;
    await save(key, { [key]: on }, on ? 'Turned on' : 'Turned off');
  };
  const rain = async (on: boolean) => {
    if ((await ask({ title: on ? 'Turn on rain mode?' : 'Turn off rain mode?', body: on ? 'Every order that a rider takes, in every city, then pays the rain bonus until you turn it off.' : 'New orders no longer pay the rain bonus.', yes: on ? 'Turn on' : 'Turn off' })) === null || !(await sure('Change the rain bonus'))) return;
    await save('rainMode', { rainMode: on }, on ? 'Turned on' : 'Turned off');
  };
  const amount = async (key: string, title: string, v: Partial<Settings>) => {
    const list = Object.values(v).map((x) => money(Number(x))).join(', ');
    if ((await ask({ title, body: `New amount: ${list}. It applies to every rider.`, yes: 'Save' })) === null || !(await sure(title))) return;
    await save(key, v, 'Saved');
  };

  return (
    <Screen back title="Rules for riders" load={load}>
      {s && (
        <>
          <Txt color="muted">These rules apply to every rider. Each change is saved at once and written in the activity log.</Txt>
          {n && (
            <Tiles>
              <StatTile label="Active riders" value={String(n.activeRiders)} icon="people" />
              <StatTile label="Online now" value={String(n.onlineRiders)} icon="radio-button-on" tone="success" />
              <StatTile label="Without valid documents" value={String(n.kyc.blocked)} icon="document-text" tone={n.kyc.blocked ? 'warning' : 'neutral'} />
              <StatTile label="Missing safety training" value={String(n.training.blocked)} icon="school" tone={n.training.blocked ? 'warning' : 'neutral'} />
            </Tiles>
          )}
          {counts.error && !n ? <Txt v="small" color="danger">{`The riders could not be counted. ${counts.error.message}`}</Txt> : null}

          <Card>
            <Toggle title="Document check" sub="Recommended: on" value={s.kycGate} disabled={!!busy} onChange={(v) => void gate('kycGate', v)} />
            <Txt v="small" color="muted">A rider can go online and get orders only when an identity document (Aadhaar or PAN), the driving licence, the vehicle RC and the insurance are approved and valid. A document counts until the end of its last day. A rider with a bicycle needs only the identity document. An order that a rider already has can always be finished.</Txt>
            {n && n.kyc.blocked > 0 && <Badges>{Object.entries(n.kyc.byType).map(([k, v]) => <Badge key={k} text={`${t(KYC_TYPE[k] ?? k)}: ${v}`} />)}</Badges>}
            <Row icon="document-text" title="Rider documents" onPress={() => router.push('/p/fleet/kyc' as never)} />
          </Card>
          <Card>
            <Toggle title="Safety training check" value={s.trainingShiftGate} disabled={!!busy} onChange={(v) => void gate('trainingShiftGate', v)} />
            <Txt v="small" color="muted">A rider can go online only after passing every required training that blocks a shift. Riders who are online already stay online, and going offline is never blocked.</Txt>
          </Card>
          <Card>
            <Toggle title="Rain mode" value={s.rainMode} disabled={!!busy} onChange={(v) => void rain(v)} />
            <Txt v="small" color="muted">While on, every order that a rider takes, in every city, pays the rain bonus of the payout rules. It stays on until you turn it off.</Txt>
          </Card>

          <NumberCard key={`cap${s.maxActiveOrders}`} title="Orders at the same time" busy={busy === 'cap'} disabled={!!busy} onSave={(v) => void save('cap', v, 'Saved')}
            fields={[{ key: 'maxActiveOrders', label: 'Most orders for one rider', value: s.maxActiveOrders, min: 1, max: 10, whole: true }]}>
            <Txt v="small" color="muted">A lower number never takes away orders that a rider already has.</Txt>
          </NumberCard>
          <NumberCard key={`cod${s.codLimit}`} title="Cash limit" busy={busy === 'cod'} disabled={!!busy} onSave={(v) => void amount('cod', 'Change the cash limit', v)}
            fields={[{ key: 'codLimit', label: 'Most cash with one rider (₹)', value: s.codLimit, min: 500, max: 50_000, whole: true }]}>
            <Txt v="small" color="muted">Counts cash not yet deposited, and cash still to collect. At the limit, new cash orders go to other riders. Riders of one restaurant have no limit, because their cash goes to the restaurant. A rider with no cash can always take one cash order.</Txt>
          </NumberCard>
          <NumberCard key={`goals${s.dailyGoal}/${s.weeklyGoal}`} title="Earnings goals" busy={busy === 'goals'} disabled={!!busy} onSave={(v) => void save('goals', v, 'Saved')}
            fields={[{ key: 'dailyGoal', label: 'Goal for a day (₹)', value: s.dailyGoal, min: 1, max: 100_000 }, { key: 'weeklyGoal', label: 'Goal for a week (₹)', value: s.weeklyGoal, min: 1, max: 1_000_000 }]}>
            <Txt v="small" color="muted">The bars in the rider app. They do not change pay, bonuses or payouts.</Txt>
          </NumberCard>
          <NumberCard key={`ref${s.referralBonus}`} title="Referral bonus" busy={busy === 'referral'} disabled={!!busy} onSave={(v) => void amount('referral', 'Change the referral bonus', v)}
            fields={[{ key: 'referralBonus', label: 'Bonus for one new rider (₹)', value: s.referralBonus, min: 1, max: 10_000 }]}>
            <Txt v="small" color="muted">For new referrals. Those on the list keep their amount.</Txt>
          </NumberCard>
          <Card>
            <Row icon="timer" title="When riders are invited" sub="Before the food is ready, or after" onPress={() => router.push('/p/fleet/dispatch' as never)} />
            <Row icon="gift" title="Rider referrals" onPress={() => router.push('/p/fleet/referrals' as never)} />
          </Card>
        </>
      )}
    </Screen>
  );
}
