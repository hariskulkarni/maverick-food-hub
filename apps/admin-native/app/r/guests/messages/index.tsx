import { MessageList } from '@/components/support/messages';

export default function Messages() {
  return <MessageList side={{ api: '/api/admin/messages', to: '/r/guests/messages', canWrite: true }} />;
}
