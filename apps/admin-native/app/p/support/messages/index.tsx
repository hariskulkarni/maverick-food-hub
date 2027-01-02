import { MessageList } from '@/components/support/messages';
import { useSession } from '@/lib/session';

export default function Messages() {
  const { me } = useSession();
  return <MessageList side={{ api: '/api/platform/messages', to: '/p/support/messages', canWrite: !!me?.can.includes('ops:write') }} />;
}
