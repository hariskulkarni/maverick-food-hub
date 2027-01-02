import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Note, Pick, Segments, Ticks, TimeField } from '@/components/menu/parts';
import { CategoryPicker, DishPicker } from '@/components/offers/dish-picker';
import { DayPicker, HoursText, NumberField, PriorityField, Stepper, WidePhoto } from '@/components/offers/parts';
import { OfferPreview } from '@/components/offers/preview';
import { useDraft } from '@/components/offers/use-draft';
import { useChoices, usePromotions } from '@/components/offers/use-promotions';
import { WhenField } from '@/components/offers/when-field';
import { Button, Card, Empty, Field, Screen, Toggle, Txt } from '@/components/ui';
import { money } from '@/lib/format';
import { changes, channelLocked, CREATABLE, eitherOff, NOT_USABLE, OFFER_TYPES, offerBody, offerDraft, offerType, offerWrong, usable, withType, type Channel, type Fulfillment, type Offer, type OfferDraft, type OfferType, type Promotions, type Scope } from '@/lib/offers';
import { rowsWindow, windowRows } from '@/lib/offers-when';
import { space } from '@/lib/theme';

export default function OfferScreen() {
  const { id, type } = useLocalSearchParams<{ id?: string; type?: OfferType }>();
  const load = usePromotions();
  const p = load.data;
  const offer = p?.offers.find((o) => o.id === id);
  if (p && (offer || !id)) return <OfferForm key={id ?? 'new'} p={p} offer={offer} type={CREATABLE.find((t) => t.id === type)?.id ?? 'PERCENTAGE'} reload={load.reload} />;
  return <Screen back title="Offer" load={load}>{p && <Empty icon="pricetag-outline" title="This offer is not here any more" body="You may have changed the restaurant." />}</Screen>;
}

const SCOPES: { id: Scope; label: string }[] = [{ id: 'ALL', label: 'Any dish' }, { id: 'CATEGORY', label: 'Categories' }, { id: 'ITEMS', label: 'Dishes' }];
const CHANNELS: { id: Channel; label: string }[] = [{ id: 'ANY', label: 'Everywhere' }, { id: 'ONLINE', label: 'Online' }, { id: 'DINE_IN', label: 'At the table' }];
const Title = ({ children }: { children: string }) => <Txt v="heading" accessibilityRole="header" style={{ marginTop: space.md }}>{children}</Txt>;

function OfferForm({ p, offer, type, reload }: { p: Promotions; offer?: Offer; type: OfferType; reload: () => Promise<void> }) {
  const router = useRouter();
  const start = offerDraft(offer ?? { type });
  const f = useDraft(start, offerWrong);
  const { data: d, set, errors } = f;
  const choices = useChoices(p, d.branchId);
  // An offer for the table that exists already keeps its type in the list; a new one cannot be made.
  const types = OFFER_TYPES.filter((t) => t.id === offer?.type || CREATABLE.some((x) => x.id === t.id));
  const odd = !!offer && JSON.stringify(windowRows(rowsWindow(offer.schedules)).map(key).sort()) !== JSON.stringify(offer.schedules.map(key).sort());

  const save = () => {
    const body = offerBody(d);
    const json = offer ? changes(body, offerBody(start)) : body;
    return f.save(offer ? `/api/admin/offers/${offer.id}` : '/api/admin/offers', offer ? 'PATCH' : 'POST', json, async () => { await reload(); f.leave(() => router.back()); });
  };
  /** One branch only has its own dishes: those of the others leave the offer. */
  const setBranch = (branchId: string | null) => {
    const dish = new Set(p.dishes.filter((x) => !branchId || x.branchId === branchId).map((x) => x.id));
    const cat = new Set(p.categories.filter((x) => !branchId || x.branchId === branchId).map((x) => x.id));
    const keep = (ids: string[], has: Set<string>) => ids.filter((x) => has.has(x));
    set({
      branchId, categoryIds: keep(d.categoryIds, cat), itemIds: keep(d.itemIds, dish), buyCategoryIds: keep(d.buyCategoryIds, cat), getCategoryIds: keep(d.getCategoryIds, cat),
      buyItemIds: keep(d.buyItemIds, dish), getItemIds: keep(d.getItemIds, dish), together: d.together.filter((i) => dish.has(i.id)), giftId: d.giftId && dish.has(d.giftId) ? d.giftId : null,
    });
  };

  return (
    <Screen back title={offer ? 'Edit offer' : 'New offer'} footer={<Button title={offer ? 'Save changes' : 'Create the offer'} busy={f.busy} disabled={f.sending || (!!offer && !f.dirty)} onPress={() => void save()} />}>
      {!usable(d) && <Note>{NOT_USABLE}</Note>}
      <Pick<OfferType> label="Type" value={d.type} options={types.map((t) => ({ id: t.id, label: t.label, sub: t.hint }))} onChange={(t) => set(withType(t))} />
      <Txt v="small" color="muted">{offerType(d.type).hint}</Txt>
      <Field label="Name" value={d.name} maxLength={200} error={errors.name} onChangeText={(name) => set({ name })} placeholder="Customers see this name" />
      <Field label="Description" value={d.description} maxLength={1000} multiline error={errors.description} onChangeText={(description) => set({ description })} placeholder="One line about the offer" />

      <Title>Reward</Title>
      <Reward d={d} set={set} errors={errors} choices={choices} p={p} />

      <Title>How customers get it</Title>
      <Card><Toggle title="Applies by itself" sub="Customers need no code" value={d.autoApply} onChange={(autoApply) => set({ autoApply })} /></Card>
      <Field label="Code" value={d.code} autoCapitalize="characters" autoCorrect={false} maxLength={40} error={errors.code} onChangeText={(v) => set({ code: v.toUpperCase().replace(/\s/g, '') })} hint="Customers type it at checkout. Leave it empty if the offer applies by itself." />
      <NumberField label="Smallest order (₹)" value={d.minOrderAmount} onChange={(minOrderAmount) => set({ minOrderAmount })} hint="Empty: any order" error={errors.minOrderAmount} />
      {d.type === 'REPEAT_CUSTOMER' && <NumberField whole label="Completed orders needed" value={d.minCustomerOrders} onChange={(minCustomerOrders) => set({ minCustomerOrders })} error={errors.minCustomerOrders} />}

      <Title>Where it applies</Title>
      {p.branches.length > 1 && <Pick label="Branch" value={d.branchId ?? ''} options={[{ id: '', label: 'All branches' }, ...p.branches.map((b) => ({ id: b.id, label: b.name, raw: true }))]} onChange={(v) => setBranch(v || null)} />}
      <CategoryPicker label="Categories" categories={choices.categories} value={d.categoryIds} onChange={(categoryIds) => set({ categoryIds })} empty={d.itemIds.length ? 'No category' : 'Whole menu'} />
      <DishPicker label="Dishes" dishes={choices.dishes} categories={choices.categories} value={d.itemIds} onChange={(itemIds) => set({ itemIds })} empty={d.categoryIds.length ? 'No single dish' : 'Whole menu'} hint="With both empty, the offer applies to the whole menu." />
      <Ticks label="Kinds of order" options={[{ id: 'DELIVERY', name: 'Delivery' }, { id: 'PICKUP', name: 'Pickup' }, { id: 'DINE_IN', name: 'Dine-in' }]} value={d.fulfillmentScope} onChange={(v) => set({ fulfillmentScope: v as Fulfillment[] })} />
      <Txt v="small" color="muted">None ticked: all kinds of order.</Txt>
      {channelLocked(d.type) ? <Txt v="small" color="muted">This type sets by itself where the offer is handed out and used.</Txt> : (
        <>
          <Segments<Channel> label="Where it is handed out" value={d.issuedChannel} options={CHANNELS} onChange={(issuedChannel) => set({ issuedChannel })} />
          <Segments<Channel> label="Where it is used" value={d.redeemChannel} options={CHANNELS} onChange={(redeemChannel) => set({ redeemChannel })} />
        </>
      )}

      <Title>When</Title>
      <WhenField label="Starts" value={d.validFrom} onChange={(validFrom) => set({ validFrom })} empty="Right away" error={errors.validFrom} />
      <WhenField label="Ends" value={d.validTo} onChange={(validTo) => set({ validTo })} empty="No end" atEnd error={errors.validTo} />
      {odd && <Note tone="info">This offer has different hours on different days. They stay as they are until you change the days or hours below.</Note>}
      {odd && <HoursText rows={offer.schedules} />}
      <Txt v="small">Days</Txt>
      <DayPicker value={d.hours.days} onChange={(days) => set({ hours: { ...d.hours, days } })} />
      <Txt v="small" color="muted">None chosen: every day.</Txt>
      <Card><Toggle title="Only at some hours" sub="Otherwise it runs all day" value={d.hours.start !== null || d.hours.end !== null} onChange={(on) => set({ hours: { ...d.hours, start: on ? 1020 : null, end: on ? 1320 : null } })} /></Card>
      {d.hours.start !== null && d.hours.end !== null && (
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <TimeField label="From" value={d.hours.start} onChange={(s) => set({ hours: { ...d.hours, start: s } })} />
          <TimeField label="To" end value={d.hours.end} onChange={(e) => set({ hours: { ...d.hours, end: e } })} />
        </View>
      )}
      {errors.hours ? <Txt v="small" color="danger">{errors.hours}</Txt> : d.hours.start !== null && d.hours.end !== null && d.hours.end < d.hours.start ? <Txt v="small" color="muted">It runs into the next morning.</Txt> : null}

      <Title>Limits</Title>
      <NumberField whole label="Uses in total" value={d.usageLimit} onChange={(usageLimit) => set({ usageLimit })} hint="Empty: no limit" error={errors.usageLimit} />
      <NumberField whole label="Uses per customer" value={d.perUserLimit} onChange={(perUserLimit) => set({ perUserLimit })} error={errors.perUserLimit} />
      <PriorityField value={d.priority} onChange={(priority) => set({ priority })} />
      <Card>
        <Toggle title="Adds up with other offers" sub="Only offers with this switch on add up. Otherwise the best one counts." value={d.stackable} onChange={(stackable) => set({ stackable })} />
      </Card>

      <Title>Photo</Title>
      <WidePhoto value={d.imageUrl} folder="offers" onChange={(imageUrl) => set({ imageUrl })} onBusy={f.setSending} />

      <OfferPreview ready={Object.keys(f.wrong).every((k) => ['name', 'code', 'hours', 'validTo'].includes(k))} draft={d} dishes={p.dishes} firstBranch={p.branches[0]?.id} />

      <Card><Toggle title="Offer is on" sub={d.isActive ? 'It runs in the time you chose' : 'Customers do not see it'} value={d.isActive} onChange={(isActive) => set({ isActive })} /></Card>
      {offer && <Txt v="small" color="muted">Past orders refer to their offer, so it cannot be deleted. Switch it off to stop it.</Txt>}
    </Screen>
  );
}
const key = (r: { dayOfWeek: number; startMin: number; endMin: number }) => `${r.dayOfWeek}-${r.startMin}-${r.endMin}`;

function Reward({ d, set, errors, choices, p }: { d: OfferDraft; set: (patch: Partial<OfferDraft>) => void; errors: Record<string, string>; choices: ReturnType<typeof useChoices>; p: Promotions }) {
  const percent = <NumberField whole label="Percent off" value={d.percentOff} onChange={(percentOff) => set({ percentOff })} error={errors.percentOff} />;
  const flat = <NumberField label="Amount off (₹)" value={d.flatOff} onChange={(flatOff) => set({ flatOff })} error={errors.flatOff} hint={eitherOff(d.type) ? 'If you fill in both, the amount counts.' : undefined} />;
  const most = <NumberField label="At most (₹)" value={d.maxDiscount} onChange={(maxDiscount) => set({ maxDiscount })} hint="The most one order can save. Empty: no limit" error={errors.maxDiscount} />;
  const side = (s: 'buy' | 'get') => (
    <>
      <NumberField whole label={s === 'buy' ? 'Customer buys' : 'Customer gets'} value={d[`${s}Qty`]} onChange={(v) => set({ [`${s}Qty`]: v })} />
      <Segments<Scope> label={s === 'buy' ? 'From' : 'Out of'} value={d[`${s}Scope`]} options={SCOPES} onChange={(v) => set({ [`${s}Scope`]: v })} />
      {d[`${s}Scope`] === 'CATEGORY' && <CategoryPicker label={s === 'buy' ? 'Categories to buy from' : 'Categories to get from'} categories={choices.categories} value={d[`${s}CategoryIds`]} onChange={(v) => set({ [`${s}CategoryIds`]: v })} error={errors[s]} />}
      {d[`${s}Scope`] === 'ITEMS' && <DishPicker label={s === 'buy' ? 'Dishes to buy' : 'Dishes to get'} dishes={choices.dishes} categories={choices.categories} value={d[`${s}ItemIds`]} onChange={(v) => set({ [`${s}ItemIds`]: v })} error={errors[s]} />}
    </>
  );
  if (d.type === 'PERCENTAGE') return <>{percent}{most}</>;
  if (d.type === 'FIXED') return flat;
  if (eitherOff(d.type)) return <>{percent}{flat}{most}</>;
  if (d.type === 'FREE_ITEM_ABOVE') {
    return (
      <>
        <DishPicker single label="Free dish" dishes={choices.dishes} categories={choices.categories} value={d.giftId ? [d.giftId] : []} onChange={(v) => set({ giftId: v[0] ?? null })} empty="Choose a dish" error={errors.giftId} />
        <NumberField label="Free from an order of (₹)" value={d.giftFrom} onChange={(giftFrom) => set({ giftFrom })} error={errors.giftFrom} />
      </>
    );
  }
  if (d.type === 'COMBO_DISCOUNT') {
    const apart = d.together.reduce((n, i) => n + (p.dishes.find((x) => x.id === i.id)?.price ?? 0) * i.qty, 0);
    return (
      <>
        <DishPicker label="Dishes together" dishes={choices.dishes} categories={choices.categories} value={d.together.map((i) => i.id)} error={errors.together} onChange={(v) => set({ together: v.map((id) => d.together.find((i) => i.id === id) ?? { id, qty: 1 }) })} />
        <Quantities p={p} items={d.together} onChange={(together) => set({ together })} />
        <NumberField label="Price for all of them (₹)" value={d.togetherPrice} onChange={(togetherPrice) => set({ togetherPrice })} error={errors.togetherPrice} hint={apart ? `One by one they cost ${money(apart)}` : undefined} />
      </>
    );
  }
  return (
    <>
      {side('buy')}
      {side('get')}
      <Segments label="Discount on what they get" value={d.getDiscountType} options={[{ id: 'PERCENT', label: 'Percent off' }, { id: 'FIXED', label: 'Amount off' }, { id: 'FIXED_PRICE', label: 'Fixed price' }]} onChange={(getDiscountType) => set({ getDiscountType })} />
      <NumberField label={d.getDiscountType === 'PERCENT' ? 'Percent off' : d.getDiscountType === 'FIXED' ? 'Amount off each (₹)' : 'Price of each (₹)'} value={d.getDiscountValue} onChange={(getDiscountValue) => set({ getDiscountValue })} error={errors.getDiscountValue} hint={d.getDiscountType === 'PERCENT' ? '100 percent: free' : undefined} />
      <Segments label="Which dish is discounted" value={d.getItemSelect} options={[{ id: 'LOWER', label: 'The cheapest' }, { id: 'HIGHER', label: 'The dearest' }, { id: 'SAME', label: 'The same dish' }]} onChange={(getItemSelect) => set({ getItemSelect })} />
      {most}
    </>
  );
}

function Quantities({ p, items, onChange }: { p: Promotions; items: { id: string; qty: number }[]; onChange: (items: { id: string; qty: number }[]) => void }) {
  return items.length === 0 ? null : (
    <Card>
      {items.map((i) => {
        const name = p.dishes.find((x) => x.id === i.id)?.name ?? '';
        return <View key={i.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}><Txt translate="no" style={{ flex: 1 }}>{name}</Txt><Stepper label={`How many: ${name}`} value={i.qty} onChange={(qty) => onChange(items.map((x) => (x.id === i.id ? { ...x, qty } : x)))} /></View>;
      })}
    </Card>
  );
}
