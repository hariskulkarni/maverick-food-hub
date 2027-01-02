import type { NextRequest } from 'next/server';
import { staffCustomerName } from '@/lib/phone-order';
import { loadAdminOrderDetail } from '@/server/admin-order-detail';
import { withPrepSuggestion } from '@/server/dispatch/prep';
import { accessibleOrderScope, tenantAdminOrError } from '@/server/tenancy';

export const dynamic = 'force-dynamic';

/** GET /api/app/admin/orders/[id] : what the order's page on the website shows, field by field. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const scope = await accessibleOrderScope({ adminOnly: true });
  const found = scope && (await loadAdminOrderDetail(id, scope.branchIds));
  if (!found) return Response.json({ error: 'Order not found.', reason: 'not_found' }, { status: 404 });
  const { order: o, feedback } = found;
  const [order] = await withPrepSuggestion([{
    id: o.id, code: o.code, branchId: o.branchId, status: o.status, placedAt: o.placedAt,
    fulfillmentType: o.fulfillmentType, source: o.source, paymentMethod: o.paymentMethod,
    payments: o.payments.map((p) => ({ status: p.status, method: p.method })),
    scheduledFor: o.scheduledFor, estimatedReadyAt: o.estimatedReadyAt, pickupCode: o.pickupCode,
    cancelReason: o.cancelReason, customerNotes: o.customerNotes,
    subtotal: o.subtotal, total: o.total, taxAmount: o.taxAmount, deliveryFee: o.deliveryFee, packagingFee: o.packagingFee,
    discountAmount: o.discountAmount, walletApplied: o.walletApplied, loyaltyApplied: o.loyaltyApplied,
    signupBonusApplied: o.signupBonusApplied, reservationDepositApplied: o.reservationDepositApplied,
    items: o.items.map((i) => ({
      id: i.id, name: i.name, quantity: i.quantity, unitPrice: i.unitPrice, isFreebie: i.isFreebie,
      selectedVariantName: i.selectedVariantName, modifiersSummary: i.modifiersSummary, notes: i.notes,
    })),
    customer: { name: staffCustomerName(o), phone: o.customer.phone },
    address: o.address && { line1: o.address.line1, city: o.address.city, postalCode: o.address.postalCode },
    assignment: o.assignment && {
      status: o.assignment.status,
      rider: o.assignment.rider && { id: o.assignment.rider.id, vehicleNumber: o.assignment.rider.vehicleNumber, user: { name: o.assignment.rider.user.name } },
    },
    tableName: o.reservation?.table?.name ?? null,
    statusEvents: o.statusEvents.map((e) => ({ status: e.status, createdAt: e.createdAt })),
    feedback: feedback && {
      foodRating: feedback.foodRating, overallRating: feedback.overallRating, issueTags: feedback.issueTags, comment: feedback.comment, imageUrl: feedback.imageUrl,
    },
    _label: scope.labelByBranchId[o.branchId] ?? null,
  }]);
  return Response.json(order, { headers: { 'Cache-Control': 'no-store' } });
}
