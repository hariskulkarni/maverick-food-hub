import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Card, Row, Screen, Toggle, useFeedback } from '@/components/ui';
import { STATUS, useRequests, useResponses, useReviewConfig } from '@/components/settings/reviews';
import { api } from '@/lib/api';
import { saidBy } from '@/lib/menu';
import { plural } from '@/lib/menu-rules';

export default function ReviewSettings() {
  const load = useReviewConfig();
  const responses = useResponses().data;
  const requests = useRequests().data;
  const router = useRouter();
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const d = load.data;
  const open = (part: string) => router.push(`/r/settings/reviews-${part}` as never);

  async function publish(autoPublishReviews: boolean) {
    setBusy(true);
    try {
      await api('/api/admin/reviews/config', { method: 'PATCH', json: { autoPublishReviews } });
      toast(autoPublishReviews ? 'New reviews go live by themselves' : 'New reviews wait for you');
      await load.reload();
    } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(false); }
  }

  return (
    <Screen title="Reviews" back load={load}>
      {d && (
        <>
          <Card><Toggle title="Show new customer reviews at once" sub={d.autoPublishReviews ? 'New reviews go live by themselves.' : 'New reviews stay hidden until you publish them.'} value={d.autoPublishReviews} disabled={busy} onChange={(v) => void publish(v)} /></Card>
          <Card>
            <Row icon="logo-google" title="Google connection" sub={STATUS[d.google.status === 'CONNECTED' || d.places?.connected ? 'CONNECTED' : d.google.status].text} onPress={() => open('google')} />
            <Row icon="sparkles-outline" title="Automatic replies" sub={d.autoReply.enabled ? `On: posts by itself from ${d.autoReply.autoPostMinRating} stars` : 'Off'} onPress={() => open('ai')} />
            <Row icon="send-outline" title="Asking customers for a review" sub={requests ? (requests.config.enabled ? 'On' : 'Off') : undefined} onPress={() => open('requests')} />
          </Card>
          <Card>
            <Row icon="shield-checkmark-outline" title="Words that hold back a reply" sub={responses ? plural(responses.skipKeywords.length, 'word', 'words') : undefined} onPress={() => open('rules')} />
            <Row icon="document-text-outline" title="Ready-made replies" onPress={() => open('templates')} />
            <Row icon="notifications-outline" title="Alerts and weekly summary" sub={responses ? (responses.alertEnabled ? `Alert at ${responses.alertMaxRating} stars or fewer` : 'Alerts are off') : undefined} onPress={() => open('alerts')} />
          </Card>
        </>
      )}
    </Screen>
  );
}
