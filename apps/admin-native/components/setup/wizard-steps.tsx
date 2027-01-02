/** The six steps of a new restaurant. Each step shows and changes its part of the draft; the screen decides what is next. */
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MediaField } from '@/components/content/media-field';
import { Note, Pick, Segments } from '@/components/menu/parts';
import { Head } from '@/components/people/parts';
import { Badge, Button, Card, Field, Row, Toggle, Txt } from '@/components/ui';
import { money } from '@/lib/format';
import { typedAmount, typedWhole } from '@/lib/menu-rules';
import { brandAddress, goLivePreview, STEPS, todayKey, typedAddress, webAddress, type Draft } from '@/lib/setup-rules';
import { space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';
import { LicenceFields } from './licence-fields';

export interface StepProps { d: Draft; set: (change: Partial<Draft>) => void; newKey: () => string; onBusy: (busy: boolean) => void; openMap: () => void; goTo: (step: number) => void }

function NameStep({ d, set, onBusy }: StepProps) {
  return (
    <>
      <Card>
        <Field label="Name of the restaurant" value={d.name} maxLength={120} onChangeText={(name) => set({ name, ...(d.ownAddress ? {} : { address: webAddress(name) }) })} />
        <Field label="Web address" hint={`flavrly.in/r/${d.address || '…'}. Small letters and digits only. It goes on the printed QR codes.`} value={d.address} autoCapitalize="none" autoCorrect={false}
          onChangeText={(v) => set({ address: typedAddress(v), ownAddress: v !== '' })} />
        <Field label="Kind of food" placeholder="Andhra, Chinese, Bakery" value={d.cuisine} maxLength={60} onChangeText={(cuisine) => set({ cuisine })} />
        <Field label="Commission in %" hint="What Flavrly keeps of each order. 0 to 50." value={d.commission} keyboardType="decimal-pad" maxLength={5} onChangeText={(v) => set({ commission: typedAmount(v) })} />
      </Card>
      <Card>
        <Head>For customers</Head>
        <Field label="Short line under the name" value={d.tagline} maxLength={240} onChangeText={(tagline) => set({ tagline })} />
        <Field label="Description" value={d.description} maxLength={500} multiline style={{ minHeight: 110, textAlignVertical: 'top' }} onChangeText={(description) => set({ description })} />
        <MediaField label="Logo" folder="restaurants" crop={[1, 1]} ratio={2} maxWidth={800} value={d.logo} onChange={(logo) => set({ logo })} onBusy={onBusy} />
        <MediaField label="Cover photo" hint="Wide, for example 1600 x 800." folder="restaurants" value={d.cover} onChange={(cover) => set({ cover })} onBusy={onBusy} />
      </Card>
      <Card>
        <Head>Contact</Head>
        <Field label="Phone for customers and riders" value={d.phone} keyboardType="phone-pad" maxLength={20} onChangeText={(phone) => set({ phone })} hint="Needed before the restaurant can go live." />
        <Field label="Contact email" value={d.email} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={160} onChangeText={(email) => set({ email })} />
      </Card>
    </>
  );
}

function BrandStep({ d, set }: StepProps) {
  const load = useLoad<{ brands: { id: string; name: string; tagline: string | null; status: string }[] }>('/api/platform/brands');
  const brands = (load.data?.brands ?? []).filter((b) => b.status === 'ACTIVE');
  return (
    <Card>
      <Txt color="muted">A brand puts several restaurants of one owner on one page and in one report.</Txt>
      <Segments label="Brand" value={d.brand} onChange={(brand) => set({ brand })} options={[{ id: 'solo', label: 'No brand' }, { id: 'existing', label: 'A brand we have' }, { id: 'new', label: 'New brand' }]} />
      {d.brand === 'existing' && (
        <>
          <Pick label="Which brand" value={d.brandId} options={brands.map((b) => ({ id: b.id, label: b.name, raw: true, sub: b.tagline ?? undefined }))} onChange={(brandId) => set({ brandId })} />
          {load.error && !load.data ? <><Note tone="danger">{load.error.message}</Note><Button small kind="outline" icon="refresh" title="Try again" busy={load.refreshing} onPress={load.refresh} style={{ minHeight: 48 }} /></> : null}
          {load.data && brands.length === 0 ? <Txt color="muted">There is no active brand yet. Make a new one here.</Txt> : null}
        </>
      )}
      {d.brand === 'new' && (
        <>
          <Field label="Name of the brand" value={d.brandName} maxLength={120} onChangeText={(brandName) => set({ brandName })} hint={brandAddress(d.brandName) ? `flavrly.in/brand/${brandAddress(d.brandName)}` : undefined} />
          <Field label="Short line under the name" value={d.brandTagline} maxLength={240} onChangeText={(brandTagline) => set({ brandTagline })} />
        </>
      )}
    </Card>
  );
}

function BranchStep({ d, set, openMap }: StepProps) {
  const b = d.branch;
  const put = (change: Partial<Draft['branch']>) => set({ branch: { ...b, ...change } });
  const placed = b.lat !== null && b.lng !== null;
  return (
    <>
      <Card>
        <Field label="Name of the branch" value={b.name} maxLength={120} onChangeText={(name) => put({ name })} />
        <Field label="Street address" value={b.line1} maxLength={200} multiline onChangeText={(line1) => put({ line1 })} />
        <Field label="City" value={b.city} maxLength={80} onChangeText={(city) => put({ city })} />
        <Field label="State" value={b.state} maxLength={80} onChangeText={(state) => put({ state })} />
        <Field label="PIN code" value={b.pin} keyboardType="number-pad" maxLength={6} onChangeText={(v) => put({ pin: typedWhole(v) })} />
      </Card>
      <Card>
        <Head>Place on the map</Head>
        <Txt color="muted">Delivery distance and fee are measured from here.</Txt>
        {placed ? <Txt num translate="no" selectable>{`${b.lat}, ${b.lng}`}</Txt> : <Badge text="Not set yet" tone="warning" icon="alert-circle" />}
        <Button kind={placed ? 'outline' : 'soft'} icon="location" title={placed ? 'Change the place' : 'Put it on the map'} onPress={openMap} />
      </Card>
      <Card>
        <Head>Food licence (FSSAI)</Head>
        <LicenceFields value={d.licence} onChange={(licence) => set({ licence })} />
      </Card>
      <Card>
        <Head>Hours, delivery and fees</Head>
        <Toggle title="Open every day, 11 AM to 11 PM" sub="The restaurant can change its hours later." value={b.usualHours} onChange={(usualHours) => put({ usualHours })} />
        {!b.usualHours && <Note>Without opening hours, customers could order at any time, and the restaurant cannot go live.</Note>}
        <Field label="Delivers up to, in km" value={b.radius} keyboardType="decimal-pad" maxLength={5} onChangeText={(v) => put({ radius: typedAmount(v) })} />
        <Field label="Delivery fee in ₹" value={b.baseFee} keyboardType="decimal-pad" maxLength={7} onChangeText={(v) => put({ baseFee: typedAmount(v) })} />
        <Field label="More per km in ₹" value={b.perKm} keyboardType="decimal-pad" maxLength={6} onChangeText={(v) => put({ perKm: typedAmount(v) })} />
        <Field label="Packing fee in ₹" value={b.packing} keyboardType="decimal-pad" maxLength={7} onChangeText={(v) => put({ packing: typedAmount(v) })} />
        <Field label="Tax on food in %" value={b.tax} keyboardType="decimal-pad" maxLength={5} onChangeText={(v) => put({ tax: typedAmount(v) })} />
      </Card>
    </>
  );
}

function TeamStep({ d, set, newKey }: StepProps) {
  const put = (key: string, change: Partial<Draft['staff'][number]>) => set({ staff: d.staff.map((s) => (s.key === key ? { ...s, ...change } : s)) });
  const kitchens = d.staff.filter((s) => s.role === 'KITCHEN').length;
  return (
    <>
      <Note tone="info">First passwords are made at the end and shown once. Everybody chooses their own password at the first sign-in.</Note>
      {d.staff.map((s) => (
        <Card key={s.key}>
          <Head>{s.role === 'ADMIN' ? 'Admin (the owner)' : 'Kitchen'}</Head>
          <Field label="Email" value={s.email} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={160} onChangeText={(email) => put(s.key, { email })} />
          <Field label="Name" value={s.name} maxLength={120} onChangeText={(name) => put(s.key, { name })} />
          {s.role === 'KITCHEN' && kitchens > 1 && <Button small kind="plain" icon="trash-outline" title="Remove this login" onPress={() => set({ staff: d.staff.filter((x) => x.key !== s.key) })} style={{ minHeight: 48 }} />}
        </Card>
      ))}
      <Button kind="soft" icon="add" title="Add a kitchen login" onPress={() => set({ staff: [...d.staff, { key: newKey(), role: 'KITCHEN', email: '', name: '' }] })} />
    </>
  );
}

function RidersStep({ d, set, newKey }: StepProps) {
  const put = (key: string, change: Partial<Draft['riders'][number]>) => set({ riders: d.riders.map((r) => (r.key === key ? { ...r, ...change } : r)) });
  return (
    <>
      <Txt color="muted">Optional. Riders who work for this restaurant. They sign in to the rider app with their phone number.</Txt>
      {d.riders.map((r, i) => (
        <Card key={r.key}>
          <Head>{`Rider ${i + 1}`}</Head>
          <Field label="Mobile number" value={r.phone} keyboardType="phone-pad" maxLength={20} onChangeText={(phone) => put(r.key, { phone })} />
          <Field label="Name" value={r.name} maxLength={120} onChangeText={(name) => put(r.key, { name })} />
          <Segments label="Vehicle" value={r.vehicle} onChange={(vehicle) => put(r.key, { vehicle })} options={[{ id: 'BIKE', label: 'Motorbike' }, { id: 'SCOOTER', label: 'Scooter' }, { id: 'BICYCLE', label: 'Bicycle' }]} />
          {r.vehicle !== 'BICYCLE' && <Field label="Vehicle number" value={r.number} autoCapitalize="characters" maxLength={20} onChangeText={(number) => put(r.key, { number })} />}
          <Button small kind="plain" icon="trash-outline" title="Remove this rider" onPress={() => set({ riders: d.riders.filter((x) => x.key !== r.key) })} style={{ minHeight: 48 }} />
        </Card>
      ))}
      <Button kind="soft" icon="add" title="Add a rider" onPress={() => set({ riders: [...d.riders, { key: newKey(), phone: '', name: '', vehicle: 'BIKE', number: '' }] })} />
    </>
  );
}

function CheckStep({ d, set, newKey, goTo }: StepProps) {
  const { c } = useTheme();
  const b = d.branch;
  const table = (key: string, change: Partial<Draft['tables'][number]>) => set({ tables: d.tables.map((t) => (t.key === key ? { ...t, ...change } : t)) });
  const lines: { title: string; sub: string; step: number }[] = [
    { title: d.name || '—', sub: `/r/${d.address} · ${d.commission || '0'}%`, step: 0 },
    { title: STEPS[1], sub: d.brand === 'new' ? d.brandName : d.brand === 'existing' ? 'A brand we have' : 'No brand', step: 1 },
    { title: b.name || '—', sub: [b.line1, b.city, b.pin].filter(Boolean).join(', ') || '—', step: 2 },
    { title: 'Delivery', sub: `${b.radius} km · ${money(b.baseFee)} + ${money(b.perKm)}/km`, step: 2 },
    { title: 'Team', sub: d.staff.map((s) => s.email).filter(Boolean).join(', ') || '—', step: 3 },
    { title: 'Riders', sub: String(d.riders.length), step: 4 },
  ];
  return (
    <>
      <Card>{lines.map((l) => <Row key={l.title + l.step} title={l.title} sub={l.sub} onPress={() => goTo(l.step)} />)}</Card>
      <Card>
        <Toggle title="Start with an example menu" sub="A few dishes to edit, so that the page is not empty." value={d.starterMenu} onChange={(starterMenu) => set({ starterMenu })} />
        <Toggle title="May give free gifts" sub="Lets the restaurant add a free dish above an amount." value={d.freebies} onChange={(freebies) => set({ freebies })} />
        <Toggle title="Takes table bookings" value={d.dineIn} onChange={(dineIn) => set({ dineIn })} />
      </Card>
      {d.dineIn && (
        <Card>
          <Head>Table bookings</Head>
          <Field label="Deposit in ₹" value={d.deposit} keyboardType="number-pad" maxLength={6} onChangeText={(v) => set({ deposit: typedWhole(v) })} />
          <Field label="Discount on the bill in %" value={d.discount} keyboardType="number-pad" maxLength={3} onChangeText={(v) => set({ discount: typedWhole(v) })} />
          <Field label="A table is kept for, in minutes" value={d.minutes} keyboardType="number-pad" maxLength={3} onChangeText={(v) => set({ minutes: typedWhole(v) })} />
          {d.tables.map((t, i) => (
            <View key={t.key} style={{ gap: space.sm }}>
              <View style={{ flexDirection: 'row', gap: space.md }}>
                <View style={{ flex: 2 }}><Field label={`Table ${i + 1}`} value={t.name} maxLength={60} onChangeText={(name) => table(t.key, { name })} /></View>
                <View style={{ flex: 1 }}><Field label="Seats" value={t.seats} keyboardType="number-pad" maxLength={2} onChangeText={(v) => table(t.key, { seats: typedWhole(v) })} /></View>
              </View>
              <Button small kind="plain" icon="trash-outline" title="Remove this table" onPress={() => set({ tables: d.tables.filter((x) => x.key !== t.key) })} style={{ minHeight: 48 }} />
            </View>
          ))}
          <Button kind="soft" icon="add" title="Add a table" disabled={d.tables.length >= 200} onPress={() => set({ tables: [...d.tables, { key: newKey(), name: `T${d.tables.length + 1}`, seats: '4' }] })} />
        </Card>
      )}
      <Card>
        <Head>Before it can go live</Head>
        {goLivePreview(d).map((x) => (
          <View key={x.label} accessible style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 32 }}>
            <Ionicons name={x.ok ? 'checkmark-circle' : x.required ? 'alert-circle' : 'ellipse-outline'} size={20} color={x.ok ? c.success : x.required ? c.warning : c.muted} />
            <Txt style={{ flex: 1 }}>{x.label}</Txt>
            <Txt v="small" color="muted">{x.ok ? 'Ready' : x.required ? 'Missing' : 'Optional'}</Txt>
          </View>
        ))}
        <Txt v="small" color="muted">{`Checked on this phone, ${todayKey().split('-').reverse().join('/')}. The server checks again.`}</Txt>
      </Card>
    </>
  );
}

const VIEWS = [NameStep, BrandStep, BranchStep, TeamStep, RidersStep, CheckStep];
export function WizardStep(p: StepProps) {
  const View = VIEWS[p.d.step] ?? NameStep;
  return <View {...p} />;
}
