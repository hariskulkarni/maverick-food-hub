import { View } from 'react-native';
import { usePg } from '@/components/money/pg';
import { Badge, Card, Screen, Txt } from '@/components/ui';
import { dayClock } from '@/lib/format';
import { rupees, words } from '@/lib/money';
import { space } from '@/lib/theme';

export default function PgCredits() {
  const load = usePg();
  const d = load.data;
  return (
    <Screen title="Bank credits" back load={load}>
      <Txt v="heading" accessibilityRole="header">Credits without a payment</Txt>
      <Txt v="small" color="muted">Credits on your statement that no payment claims yet. They are never hidden. Flavrly reviews them.</Txt>
      {d?.unmatchedCredits.length === 0 && <Txt color="muted">None.</Txt>}
      {d?.unmatchedCredits.map((t) => (
        <Card key={t.id}>
          <View style={{ flexDirection: 'row', gap: space.sm }}><Txt v="strong" translate="no" selectable style={{ flex: 1 }}>{t.bankReference}</Txt><Txt v="heading" num>{rupees(t.amountPaise)}</Txt></View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}><Badge text={words(t.source)} /><Badge text={words(t.status)} tone="warning" /></View>
          {t.narrationRedacted && <Txt v="small" translate="no">{t.narrationRedacted}</Txt>}
          <Txt v="small" color="muted">{dayClock(t.valueAt)}</Txt>
        </Card>
      ))}
      <Txt v="heading" accessibilityRole="header">Open exceptions</Txt>
      <Txt v="small" color="muted">Flavrly resolves exceptions. Late or double payments are refunded through them.</Txt>
      {d?.exceptions.length === 0 && <Txt color="muted">None.</Txt>}
      {d?.exceptions.map((e) => (
        <Card key={e.id}>
          <View style={{ flexDirection: 'row', gap: space.sm }}><Txt v="strong" style={{ flex: 1 }}>{words(e.kind)}</Txt><Txt v="heading" num>{rupees(e.amountPaise)}</Txt></View>
          <Badge text={words(e.status)} tone="warning" />
          {e.orderCode && <Txt v="small" translate="no">{e.orderCode}</Txt>}
          <Txt v="small" color="muted">{dayClock(e.createdAt)}</Txt>
        </Card>
      ))}
    </Screen>
  );
}
