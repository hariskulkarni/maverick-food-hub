/**
 * Platform · Feedback
 *
 * Server component. Loads the last-30-day summary aggregated by
 * restaurant and by rider for the Overview/By Rider tabs, plus a flat
 * "recent" list (full SUPER_ADMIN visibility — no redaction). Heavy
 * filtering lives in the client.
 */
import { requireCapability } from '@/server/tenancy';
import { loadPlatformFeedback } from '@/server/support-pages';
import { FeedbackClient } from './feedback-client';

export const metadata = { title: 'Platform · Feedback' };
export const dynamic = 'force-dynamic';

export default async function PlatformFeedbackPage() {
  await requireCapability('ops:read');

  const data = await loadPlatformFeedback();

  return (
    <div className="p-4 sm:p-6 max-w-7xl space-y-4">
      <header>
        <h1 className="display text-2xl font-semibold">Feedback</h1>
        <p className="text-sm text-muted-foreground">Platform-wide ratings across all restaurants and riders (last 30 days).</p>
      </header>
      <FeedbackClient
        initial={JSON.parse(JSON.stringify(data))}
      />
    </div>
  );
}
