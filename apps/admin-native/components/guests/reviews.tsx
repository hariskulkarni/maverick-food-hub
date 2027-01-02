import { Badge } from '@/components/ui';
import { createStore } from '@/lib/store';
import type { Tone } from '@/lib/theme';

export type ReplyState = 'DRAFT' | 'PENDING_APPROVAL' | 'POSTED' | 'FAILED' | 'SKIPPED';
export interface Review {
  id: string; reviewerName: string | null; rating: number; comment: string | null; reviewCreatedAt: string; reviewUpdatedAt?: string | null;
  /** 'places' is read-only: the reply is written on Google. */ source?: 'gbp' | 'places';
  media?: { url: string; thumbnailUrl: string | null }[]; hasOrderMatch?: boolean; overdue?: boolean;
  reply: { state: ReplyState; text: string | null; postedAt: string | null; error?: string | null; holdReason?: string | null; moderationState?: string | null; policyViolation?: string | null; reviewReplyUrl?: string | null } | null;
}
export interface Reviews { reviews: Review[]; nextCursor: string | null; slaHours: number }

const LOOK: Record<ReplyState, { text: string; tone: Tone }> = {
  POSTED: { text: 'Posted', tone: 'success' }, PENDING_APPROVAL: { text: 'Draft waiting for you', tone: 'warning' }, DRAFT: { text: 'Saved draft', tone: 'warning' }, FAILED: { text: 'Failed', tone: 'danger' }, SKIPPED: { text: 'Skipped', tone: 'neutral' },
};
export const ReplyBadge = ({ r }: { r: Review }) => (r.reply ? <Badge {...LOOK[r.reply.state]} /> : <Badge text="No reply yet" />);

/** A review as the reply screen last saw it, for the further pages of the list, which are not loaded again. */
export const seenReview = createStore<Review | null>(null);
