import { Badge } from '@/components/ui/badge';
import { customerStatusLabel, type STATUS_LABELS } from '@/lib/utils';

const VARIANT: Record<string, 'default' | 'secondary' | 'success' | 'warning' | 'destructive' | 'outline' | 'muted'> = {
  RECEIVED: 'warning',
  ACCEPTED: 'default',
  PREPARING: 'default',
  READY: 'default',
  OUT_FOR_DELIVERY: 'default',
  DELIVERED: 'success',
  CANCELLED: 'destructive',
  REFUND_INITIATED: 'warning',
  REFUNDED: 'muted',
  PAYMENT_FAILED: 'destructive'
};

export function OrderStatusBadge({ status, fulfillmentType }: { status: keyof typeof STATUS_LABELS; fulfillmentType?: string | null }) {
  return <Badge variant={VARIANT[status] ?? 'default'}>{customerStatusLabel(status, fulfillmentType)}</Badge>;
}
