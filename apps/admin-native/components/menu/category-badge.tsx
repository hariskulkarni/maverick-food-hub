import { Badge } from '@/components/ui';
import type { Category } from '@/lib/menu-rules';

/** Whether customers can order from the category right now. */
export function CategoryBadge({ category: c }: { category: Category }) {
  if (!c.isActive) return <Badge text="Switched off" tone="danger" icon="eye-off-outline" />;
  // `status` is the server's answer of the last load: 'disabled' is from before it was switched on here.
  if (!c.scheduleEnabled) return null;
  if (c.status === 'no_schedule_rows') return <Badge text="No hours set" tone="warning" icon="alert-circle-outline" />;
  return c.status === 'off_hours' ? <Badge text="Closed at this hour" tone="warning" icon="time-outline" /> : <Badge text="On schedule" tone="success" icon="time-outline" />;
}
