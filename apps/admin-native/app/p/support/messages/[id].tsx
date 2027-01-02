import { MessageThread } from '@/components/support/messages';
import { useSession } from '@/lib/session';

export default function Conversation() {
  const { me } = useSession();
  return <MessageThread side={{ api: '/api/platform/messages', to: '/p/support/messages', canWrite: !!me?.can.includes('ops:write') }} />;
}
