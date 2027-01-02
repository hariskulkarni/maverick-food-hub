import { useLocalSearchParams, useRouter } from 'expo-router';
import { Badge, Button, Card, Empty, Row, Screen, Txt, type IconName } from '@/components/ui';
import { useSave } from '@/components/settings/form';
import { CHECK_ICON, SETUP, useSetup, type Setup, type StepKey } from '@/components/settings/setup';
import { api } from '@/lib/api';

type Link = [icon: IconName, title: string, path: string];
const LINKS: Partial<Record<StepKey, Link[]>> = {
  profile: [['storefront-outline', 'Name, logo and contact', '/r/settings/profile'], ['color-palette-outline', 'Colours of your page', '/r/storefront/design']],
  menu: [['albums-outline', 'Start from a sample menu', '/r/settings/setup-menu'], ['cloud-upload-outline', 'Load a menu file', '/r/menu/import'], ['add-circle-outline', 'Add one dish', '/r/menu/dish']],
  staff: [['people-outline', 'Team', '/r/team']],
  payments: [['link-outline', 'Connected services', '/r/storefront/integrations'], ['git-branch-outline', 'How orders work', '/r/settings/order-flow']],
  notifications: [['link-outline', 'Connected services', '/r/storefront/integrations'], ['call-outline', 'Your phone and email', '/r/settings/profile'], ['mail-outline', 'Messages sent', '/r/storefront/messages']],
  storefront: [['qr-code-outline', 'Link, QR code and announcement', '/r/settings/page-link']],
};
const WHY: Partial<Record<StepKey, string>> = {
  legal: 'Every kitchen that sells food in India needs an FSSAI licence or registration for its own address. GST details are only needed when you are registered for GST.',
  branches: 'Riders, delivery charges and the delivery area all start from the map pin of the branch.',
  menu: 'Customers can only order dishes that are switched on and have a price.',
  delivery: 'Orders from outside your delivery area are refused, and customers see the charge before they pay.',
  staff: 'Give each person their own login, with only what they need.',
  notifications: 'Customers hear about their order by message. Without your own sender, the one of Flavrly is used where it is set up.',
  storefront: 'Orders through your own link and QR code come straight to you.',
};
const SENDERS: [string, string[]][] = [['SMS', ['FAST2SMS', 'TEXTLOCAL', 'TWILIO_SMS']], ['WhatsApp', ['META_WHATSAPP', 'TWILIO_WHATSAPP']], ['Email', ['SMTP', 'ZOHO_SMTP', 'BREVO_SMTP']]];
const CYCLE: Record<string, string> = { DAILY: 'Every day', T_PLUS_1: 'The next working day' };

/** Connected or not; the keys themselves are typed on the connections screen. */
function Connections({ d, ids }: { d: Setup; ids: string[] }) {
  return ids.map((id) => d.integrations.find((i) => i.provider === id)).filter((i) => !!i).map((i) => (
    <Row key={i.provider} raw title={i.title} right={<Badge text={i.status === 'CONNECTED' ? 'Connected' : i.status === 'FAILED' ? 'Failed' : 'Not connected'} tone={i.status === 'CONNECTED' ? 'success' : i.status === 'FAILED' ? 'danger' : 'neutral'} />} />
  ));
}

export default function SetupStep() {
  const { step } = useLocalSearchParams<{ step: StepKey }>();
  const load = useSetup();
  const router = useRouter();
  const d = load.data;
  const { busy, save } = useSave(false);
  const def = d?.stepList.find((s) => s.key === step);
  const checks = d?.readiness.checks.filter((c) => c.step === step) ?? [];
  const branches = d?.branches.filter((b) => b.isActive) ?? [];
  const go = (path: string) => router.push(path as never);
  const links: Link[] = [
    ...(LINKS[step] ?? []),
    ...(step === 'legal' ? [['receipt-outline', 'Business name, GSTIN and PAN', '/r/settings/tax'] as Link] : []),
  ];
  const mark = (state: 'done' | 'skipped') => {
    const keys = d!.stepList.map((s) => s.key);
    return save(() => api(SETUP, { method: 'PATCH', json: { step, state, currentStep: keys[keys.indexOf(step) + 1] ?? 'golive' } }), state === 'done' ? 'Step done' : 'Kept for later');
  };
  const needed = checks.some((c) => c.required && !c.ok);
  const done = d?.progress.steps[step] === 'done';

  return (
    <Screen title="Setup guide" back load={load} footer={def && step !== 'golive' && !done && (
      <>
        {needed && <Txt v="small" color="muted">First finish what is marked as needed.</Txt>}
        <Button title="This step is done" busy={busy} disabled={needed} onPress={() => void mark('done')} />
        {def.skippable && d?.progress.steps[step] !== 'skipped' && <Button kind="plain" title="Do it later" disabled={busy} onPress={() => void mark('skipped')} />}
      </>
    )}>
      {!def || !d ? <Empty icon="list-outline" title="This step was not found" /> : (
        <>
          <Txt v="title">{def.title}</Txt>
          <Txt color="muted">{WHY[step] ?? def.summary}</Txt>
          {checks.length > 0 && <Card>{checks.map((c) => <Row key={c.key} {...CHECK_ICON(c)} title={c.label} sub={c.detail} />)}</Card>}
          {links.length > 0 && <Card>{links.map(([icon, title, path]) => <Row key={path} icon={icon} title={title} onPress={() => go(path)} />)}</Card>}
          {(step === 'legal' || step === 'branches' || step === 'delivery') && (
            <Card>
              <Txt v="heading">{step === 'legal' ? 'Food licence of each branch' : step === 'branches' ? 'Your branches' : 'Delivery area of each branch'}</Txt>
              {branches.map((b) => <Row key={b.id} raw icon="business-outline" title={b.name}
                onPress={() => go(step === 'legal' ? `/r/settings/branch-licence?id=${b.id}` : step === 'branches' ? `/r/settings/branch?id=${b.id}` : b.zones.length ? `/r/settings/zones?branch=${b.id}` : `/r/settings/setup-zone?branch=${b.id}`)} />)}
              {step === 'branches' && <Button kind="soft" icon="add" title="Add a branch" onPress={() => go('/r/settings/new-branch')} />}
            </Card>
          )}
          {step === 'payments' && (
            <>
              <Card>
                <Txt v="heading">What you agreed with Flavrly</Txt>
                <Row title="Commission" right={<Txt num>{`${d.restaurant.commissionPct}%`}</Txt>} />
                <Row title="Fee for online payments" right={<Txt num>{`${d.restaurant.paymentFeePct}%`}</Txt>} />
                <Row title="Payouts" right={<Txt>{CYCLE[d.restaurant.settlementCycle] ?? 'Every week'}</Txt>} />
                <Txt v="small" color="muted">Ask Flavrly support to change these.</Txt>
              </Card>
              <Card><Txt v="heading">Your own payment account</Txt><Connections d={d} ids={['RAZORPAY', 'PHONEPE']} /><Txt v="small" color="muted">You do not need one. Without it, customers pay the way Flavrly set up for your restaurant.</Txt></Card>
            </>
          )}
          {step === 'notifications' && SENDERS.map(([title, ids]) => <Card key={title}><Txt v="heading">{title}</Txt><Connections d={d} ids={ids} /></Card>)}
        </>
      )}
    </Screen>
  );
}
