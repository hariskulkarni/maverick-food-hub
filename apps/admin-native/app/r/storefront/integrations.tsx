import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Badge, Card, Row, Screen, Txt } from '@/components/ui';
import { dayClock } from '@/lib/format';
import { SERVICE_STATUS, type Service } from '@/lib/integrations';
import { useOwn } from '@/lib/settings';
import { space } from '@/lib/theme';

export default function Services() {
  const load = useOwn<Service[]>('/api/admin/integrations');
  const router = useRouter();
  return (
    <Screen title="Connected services" back load={load}>
      <Txt color="muted">Each service is tested before it is saved. Secret keys are kept encrypted, and only their last 4 letters are ever shown again.</Txt>
      {/* Flavrly takes payments through Razorpay; PhonePe shows only where it is still connected. */}
      {load.data?.filter((s) => s.provider !== 'PHONEPE' || s.status === 'CONNECTED').map((s) => {
        const state = SERVICE_STATUS[s.status];
        return (
          <Card key={s.provider} label={`${s.title}, ${state.text}`} onPress={() => router.push(s.provider === 'RAZORPAY' ? '/r/money/setup' : { pathname: '/r/storefront/service', params: { provider: s.provider } } as never)}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
              <Txt v="strong" translate="no" style={{ flexGrow: 1 }}>{s.title}</Txt>
              <Badge text={state.text} tone={state.tone} />
            </View>
            <Txt v="small" color="muted" translate="no">{s.vendor}</Txt>
            {s.status === 'FAILED' && s.lastError ? <Txt v="small" color="danger">{s.lastError}</Txt> : null}
            <Txt v="small" color="muted">{s.lastTestedAt ? `Last test: ${dayClock(s.lastTestedAt)}` : 'Not tested yet.'}</Txt>
          </Card>
        );
      })}
      <Txt v="small" color="muted">When no payment service is connected, customers cannot pay online. They can still pay cash.</Txt>
      <Card>
        <Row icon="chatbubbles-outline" title="Sent messages" sub="Every text, WhatsApp, email and app message" onPress={() => router.push('/r/storefront/messages')} />
        <Row icon="swap-horizontal-outline" title="Order flow" sub="Accepting, set times, pickup and dine-in" onPress={() => router.push('/r/settings/order-flow')} />
        <Row icon="image-outline" title="Name, logo and contact" sub="Logo, large photo and contact" onPress={() => router.push('/r/settings/profile')} />
      </Card>
    </Screen>
  );
}
