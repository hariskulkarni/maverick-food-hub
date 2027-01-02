import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Button, Card, Field, Row, Txt } from '@/components/ui';
import { Note } from '@/components/menu/parts';
import { day } from '@/lib/format';
import { exact } from '@/lib/orders';
import { digitGroups, mobileDigits, type Draft, type PastLine, type PhoneRow, type SavedAddress } from '@/lib/phone-order';
import { space, useTheme } from '@/lib/theme';
import type { useCaller } from './use';

export function CallerStep({ draft, look, onPhone, onName, onAddress, onSameAgain, onOpen }: {
  draft: Draft; look: ReturnType<typeof useCaller>; onPhone: (v: string) => void; onName: (v: string) => void;
  onAddress: (a: SavedAddress) => void; onSameAgain: (items: PastLine[]) => void; onOpen: (r: PhoneRow) => void;
}) {
  const { c } = useTheme();
  /** Complain about the number only after they have left the field. */
  const [left, setLeft] = useState(false);
  const digits = mobileDigits(draft.phone);
  const { caller } = look;
  if (draft.edit) {
    return (
      <Card>
        <Txt v="heading" translate="no">{draft.callerName}</Txt>
        <Txt num translate="no">{digitGroups(draft.phone)}</Txt>
        <Txt color="muted">{`The number of an order cannot be changed. To use another number, cancel ${draft.edit.code} and start again.`}</Txt>
      </Card>
    );
  }
  const open = caller?.openPhoneOrder;
  return (
    <>
      <Field label="Customer’s mobile number" value={draft.phone} onChangeText={onPhone} keyboardType="phone-pad" autoComplete="off" importantForAutofill="no" autoFocus={!draft.phone} maxLength={20} placeholder="98765 43210"
        onBlur={() => setLeft(true)} onFocus={() => setLeft(false)} error={left && draft.phone && !digits ? 'Enter a 10-digit mobile number.' : null}
        hint={digits ? undefined : 'Type it or paste it. Spaces and +91 are fine.'} style={{ fontSize: 22, lineHeight: 30 }} />
      {look.looking && <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}><ActivityIndicator color={c.primary} /><Txt v="small" color="muted">Looking for earlier orders…</Txt></View>}
      {digits && caller ? <Txt v="small" accessibilityLiveRegion="polite">{caller.known ? 'This number has ordered from you before.' : 'No earlier orders with you.'}</Txt> : null}
      {look.error ? <><Note>{`Could not check earlier orders. ${look.error} You can still take the order.`}</Note><Button kind="outline" icon="refresh" title="Try again" onPress={look.retry} /></> : null}
      {open && (
        <Card tone="warning">
          <Txt v="strong">This number already has an unpaid order.</Txt>
          <Txt translate="no">{`${open.code}, ${exact(open.total)}: ${open.itemsSummary}`}</Txt>
          <Button kind="outline" title={`Open ${open.code}`} onPress={() => onOpen(open)} />
        </Card>
      )}
      <Field label="Customer’s name" value={draft.callerName} onChangeText={onName} autoCapitalize="words" autoComplete="off" importantForAutofill="no" maxLength={60} />
      {!!caller?.recentOrders.length && <Txt v="heading" accessibilityRole="header">Recent orders</Txt>}
      {caller?.recentOrders.map((o) => (
        <Card key={o.id}>
          <Txt v="strong" translate="no">{o.items.map((i) => `${i.quantity} ${i.name}`).join(', ')}</Txt>
          <Txt v="small" color="muted" num>{`${day(o.placedAt)}, ${exact(o.total)}`}</Txt>
          <Button kind="soft" icon="repeat" title="Same again" onPress={() => onSameAgain(o.items)} />
        </Card>
      ))}
      {!!caller?.addresses.length && (
        <Card>
          <Txt v="heading" accessibilityRole="header">Deliver to a saved address</Txt>
          {caller.addresses.map((a) => <Row key={a.id} raw icon="location-outline" title={a.label} sub={a.line} onPress={() => onAddress(a)} />)}
        </Card>
      )}
    </>
  );
}
