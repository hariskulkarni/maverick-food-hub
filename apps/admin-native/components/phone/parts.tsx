/** Small parts of the phone order screens. */
import { View } from 'react-native';
import { Button, IconButton, Txt } from '@/components/ui';
import { Note } from '@/components/menu/parts';
import { Fact } from '@/components/riders/parts';
import { exact } from '@/lib/orders';
import { radius, space, useTheme } from '@/lib/theme';
import type { QuoteState } from './use';

export function Stepper({ name, quantity, onChange }: { name: string; quantity: number; onChange: (n: number) => void }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: c.border, backgroundColor: c.card }}>
      <IconButton icon={quantity > 1 ? 'remove' : 'trash-outline'} label={quantity > 1 ? `One less ${name}` : `Remove ${name}`} onPress={() => onChange(quantity - 1)} />
      <Txt v="strong" num accessibilityLiveRegion="polite" style={{ minWidth: 24, textAlign: 'center' }}>{String(quantity)}</Txt>
      <IconButton icon="add" label={`One more ${name}`} onPress={() => onChange(quantity + 1)} />
    </View>
  );
}

/** Why the order cannot be placed as it is. */
export function Problems({ quote: { quote: q } }: { quote: QuoteState }) {
  if (!q || (!q.problems.length && q.minOrderShort <= 0)) return null;
  return (
    <>
      {q.minOrderShort > 0 && <Note>{`Add ${exact(q.minOrderShort)} more to reach the minimum order for this area.`}</Note>}
      {q.problems.map((p) => <Note key={p}>{p}</Note>)}
    </>
  );
}

/** Every amount comes from the server. */
export function Totals({ quote: s }: { quote: QuoteState }) {
  if (s.error) return <><Note tone="danger">{`Could not work out the price. ${s.error}`}</Note><Button kind="outline" icon="refresh" title="Try again" onPress={s.retry} /></>;
  const q = s.quote;
  if (!q) return s.updating ? <Txt v="small" color="muted" accessibilityLiveRegion="polite">Working out the price…</Txt> : null;
  const rows: [string, number][] = [['Dishes', q.subtotal], ['Discount', -q.discount], ['Delivery', q.delivery], ['Packing', q.packing], ['Tax', q.tax]];
  return (
    <>
      <View accessibilityState={{ busy: s.updating }} style={{ opacity: s.updating ? 0.55 : 1, gap: space.xs }}>
        {rows.filter(([label, n]) => n !== 0 || label === 'Dishes').map(([label, n]) => <Fact key={label} label={label}>{exact(n)}</Fact>)}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Txt v="heading">Total</Txt><Txt v="heading" num>{exact(q.total)}</Txt></View>
      </View>
      {!s.updating && <Problems quote={s} />}
    </>
  );
}
