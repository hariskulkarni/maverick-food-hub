import { MessageThread } from '@/components/support/messages';

export default function Conversation() {
  return <MessageThread side={{ api: '/api/admin/messages', to: '/r/guests/messages', canWrite: true }} />;
}
