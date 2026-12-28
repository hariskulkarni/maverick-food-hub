import { toast } from 'sonner';
import type { ChannelOutcome, OwnerNotice } from '@/server/onboarding-notify';

const line = (name: string, c: ChannelOutcome | null) =>
  !c ? `${name}: none on file.` : c.sent ? `${name} sent to ${c.to}.` : `${name} to ${c.to} NOT sent (${c.error ?? 'unknown error'}).`;

/** Says what really reached the owner, so the team knows when to phone them. */
export function showOwnerNotice(n: OwnerNotice) {
  const description = `${line('Email', n.email)} ${line('SMS', n.sms)}`;
  if (n.email?.sent || n.sms?.sent) toast.success('Saved. Owner notified.', { description, duration: 10_000 });
  else toast.warning('Saved, but the owner was not notified. Please phone them.', { description, duration: Infinity, closeButton: true });
}
