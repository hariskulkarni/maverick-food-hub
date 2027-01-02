/** What the customer sees and pays. The discount always comes from the server's own calculation. */
import { View } from 'react-native';
import { Image } from 'expo-image';
import { Badge, Card, Txt } from '@/components/ui';
import { day, money } from '@/lib/format';
import { picture } from '@/lib/menu';
import { exampleCart, offerBody, offerReward, previewBody, type Dish, type OfferDraft } from '@/lib/offers';
import { radius, space, useTheme } from '@/lib/theme';
import { usePreview } from './use-promotions';

function Line({ name, value, strong, raw }: { name: string; value: string; strong?: boolean; raw?: boolean }) {
  return (
    <View accessible style={{ flexDirection: 'row', gap: space.md }}>
      <Txt v={strong ? 'strong' : 'body'} style={{ flex: 1 }} translate={raw ? 'no' : undefined}>{name}</Txt>
      <Txt v={strong ? 'strong' : 'body'} num>{value}</Txt>
    </View>
  );
}

export function OfferPreview({ draft, dishes, firstBranch, ready }: { draft: OfferDraft; dishes: Dish[]; firstBranch?: string; /** The reward is filled in. */ ready: boolean }) {
  const { c } = useTheme();
  const body = offerBody(draft);
  const cart = exampleCart(draft, dishes);
  const answer = usePreview<{ subtotal: number; result: { eligible: boolean; amountOff: number; reason?: string } }>('/api/admin/offers/preview', ready && cart.length ? previewBody(draft, dishes, firstBranch) : null);
  const r = answer?.data;
  return (
    <>
      <Txt v="heading" accessibilityRole="header">What the customer gets</Txt>
      <Card style={{ gap: space.sm }}>
        {draft.imageUrl ? <Image source={picture(draft.imageUrl)} contentFit="cover" accessible={false} style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: radius.md, backgroundColor: c.sunken }} /> : null}
        <Txt v="title" color="primary">{offerReward(body)}</Txt>
        {body.name ? <Txt v="strong" translate="no">{body.name}</Txt> : null}
        {body.description ? <Txt color="muted" translate="no">{body.description}</Txt> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {body.code ? <Badge text={body.code} icon="ticket-outline" /> : null}
          {body.autoApply && <Badge text="Applies by itself" icon="flash-outline" />}
          {body.minOrderAmount ? <Badge text={`Orders from ${money(body.minOrderAmount)}`} /> : null}
          {body.validTo ? <Badge text={`Until ${day(body.validTo)}`} icon="calendar-outline" /> : null}
        </View>
      </Card>
      <Card style={{ gap: space.sm }}>
        <Txt v="strong">An example order from your menu</Txt>
        {cart.length === 0 ? <Txt color="muted">No dish fits this offer yet, so there is no example.</Txt> : (
          <>
            {cart.map((l) => <Line key={l.menuItemId} raw name={`${l.quantity} × ${l.name}`} value={money(l.unitPrice * l.quantity)} />)}
            <View accessibilityLiveRegion="polite" style={{ gap: space.sm, borderTopWidth: 1, borderTopColor: c.border, paddingTop: space.sm }}>
              {!ready ? <Txt v="small" color="muted">Finish the form to see the discount.</Txt> : answer?.error ? <Txt v="small" color="danger">{answer.error}</Txt> : !r ? <Txt v="small" color="muted">Working it out…</Txt> : r.result.eligible ? (
                <>
                  <Line name="Discount" value={`−${money(r.result.amountOff)}`} />
                  <Line strong name="Customer pays for the food" value={money(r.subtotal - r.result.amountOff)} />
                </>
              ) : <><Txt color="warning">This order gets no discount.</Txt>{r.result.reason ? <Txt v="small" color="muted">{r.result.reason}</Txt> : null}</>}
            </View>
            <Txt v="small" color="muted">Shown as if the offer runs now. Taxes and delivery are not part of it.</Txt>
          </>
        )}
      </Card>
    </>
  );
}

export function PricePreview({ name, price, body }: { name: string; price: number; body: unknown }) {
  const answer = usePreview<{ effectivePrice: number; savings: number }>('/api/admin/happy-hours/preview', body);
  return (
    <Card style={{ gap: space.sm }}>
      <Txt v="strong">An example from your menu</Txt>
      <Line raw name={name} value={money(price)} />
      <View accessibilityLiveRegion="polite" style={{ gap: space.sm }}>
        {answer?.error ? <Txt v="small" color="danger">{answer.error}</Txt> : !answer?.data ? <Txt v="small" color="muted">Working it out…</Txt> : (
          <><Line name="Customer saves" value={money(answer.data.savings)} /><Line strong name="Price in the happy hour" value={money(answer.data.effectivePrice)} /></>
        )}
      </View>
    </Card>
  );
}
