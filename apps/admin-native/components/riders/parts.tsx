/** Small parts shared by the riders map, lists and details. */
import type { ReactNode } from 'react';
import { Linking, View } from 'react-native';
import { Badge, Button, Txt, type IconName } from '@/components/ui';
import { ApiError } from '@/lib/api';
import type { ListRider } from '@/lib/map-core';
import { space, type Tone } from '@/lib/theme';

export const call = (phone: string) => void Linking.openURL(`tel:${phone}`).catch(() => {});

/** The same icons as on the map. */
export const STATE: Record<ListRider['state'], { text: string; tone: Tone; icon: IconName }> = {
  free: { text: 'No order', tone: 'success', icon: 'bicycle' },
  busy: { text: 'On an order', tone: 'info', icon: 'bag-handle' },
  late: { text: 'Old position', tone: 'warning', icon: 'time' },
  lost: { text: 'Signal lost', tone: 'neutral', icon: 'cloud-offline' },
  nogps: { text: 'No position', tone: 'warning', icon: 'navigate-circle-outline' },
  duty: { text: 'On duty', tone: 'success', icon: 'bicycle' },
  off: { text: 'Off duty', tone: 'neutral', icon: 'moon' },
};
export const StateBadge = ({ state }: { state: ListRider['state'] }) => <Badge text={STATE[state].text} tone={STATE[state].tone} icon={STATE[state].icon} />;

/** Some routes answer a refusal in plain text: show what the server said, not a general sentence. */
export const saidBy = (e: unknown) =>
  e instanceof ApiError ? (typeof e.body === 'string' && /\s/.test(e.body) && e.body.length < 200 && !e.body.includes('<') ? e.body : e.message) : String(e);

/** One fact: what it is, and its value. */
export const Fact = ({ label, children, raw }: { label: string; children: ReactNode; raw?: boolean }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: space.sm, minHeight: 28 }}>
    <Txt color="muted">{label}</Txt>
    {typeof children === 'string' ? <Txt v="strong" num translate={raw ? 'no' : undefined} style={{ flexShrink: 1 }}>{children}</Txt> : children}
  </View>
);
export const CallButton = ({ phone, title = 'Call the rider', kind = 'soft' }: { phone: string | null | undefined; title?: string; kind?: 'soft' | 'success' | 'primary' }) =>
  phone ? <Button kind={kind} icon="call" title={title} onPress={() => call(phone)} /> : null;
