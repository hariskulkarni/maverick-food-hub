import { redirect } from 'next/navigation';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { CheckoutForm } from './checkout-form';
import { checkoutGateway, youpiEnabledForRestaurant } from '@/server/payments';
import { inTestMode } from '@/server/payments/mode';
import { welcomeUrl } from '@/lib/onboarding';
import { branchOrdering } from '@/server/branch-pause';
import { customerBranches } from '@/server/customer-branch';
import { isBranchOpenAt } from '@/server/operating-hours';

export const metadata = { title: 'Checkout' };
// Read addresses live every time — never serve a cached render that could show
// a stale delivery address across devices.
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function CheckoutPage({
  searchParams
}: {
  searchParams: Promise<{ branchId?: string; notes?: string }>;
}) {
  const sp = (await searchParams) ?? {};
  const session = await auth();
  if (!session?.user?.id) {
    // Preserve the branch (and notes) through the login round-trip so the
    // correct restaurant's offers still apply when the customer returns.
    const params = new URLSearchParams();
    if (sp.branchId) params.set('branchId', sp.branchId);
    if (sp.notes) params.set('notes', sp.notes);
    const qs = params.toString();
    redirect(`/login?next=${encodeURIComponent(`/checkout${qs ? `?${qs}` : ''}`)}`);
  }
  // Checkout needs a verified mobile for delivery (Google sign-ins add it first).
  if (session.user.role === 'CUSTOMER' && !session.user.phoneVerified) {
    const params = new URLSearchParams();
    if (sp.branchId) params.set('branchId', sp.branchId);
    if (sp.notes) params.set('notes', sp.notes);
    const qs = params.toString();
    redirect(welcomeUrl(`/checkout${qs ? `?${qs}` : ''}`));
  }

  const branchInclude = {
    hours: true,
    restaurant: { select: { status: true, slug: true, name: true, scheduledOrdersEnabled: true, selfPickupEnabled: true, dineInEnabled: true, reservationDiscountPct: true } }
  };
  // Use the branch the cart is actually ordering from (passed as ?branchId=).
  // This is what makes offers/coupons resolve to the right restaurant in the
  // multi-tenant marketplace. A paused branch stays on this page with a clear
  // message; it must never be swapped for another restaurant. Only legacy links
  // that carry no branch fall back to the first active one.
  const branch = sp.branchId
    ? await prisma.branch.findUnique({ where: { id: sp.branchId }, include: branchInclude })
    : await prisma.branch.findFirst({ where: { isActive: true, restaurant: { status: 'ACTIVE' } }, orderBy: { createdAt: 'asc' }, include: branchInclude });
  if (!branch) redirect('/restaurants');
  const ordering = await branchOrdering(branch);
  const open = isBranchOpenAt(branch.hours, new Date());
  const manyBranches = (await customerBranches(branch.restaurantId)).length > 1;
  const addresses = await prisma.address.findMany({ where: { userId: session.user.id }, orderBy: { isDefault: 'desc' } });
  const wallet = await prisma.wallet.findUnique({ where: { userId: session.user.id } });
  const loyalty = await prisma.loyaltyAccount.findUnique({ where: { userId: session.user.id } });

  // Fulfillment context the checkout form needs to render the Delivery /
  // Pickup / Dine-in chooser + the scheduled-order toggle. The restaurant
  // toggles gate which options appear; the branch address backs the pickup
  // location copy; the slug routes the dine-in reservation fetch.
  const fulfillment = {
    restaurantSlug: branch.restaurant.slug,
    branchName: branch.name,
    branchAddress: `${branch.line1}, ${branch.city}${branch.postalCode ? ' ' + branch.postalCode : ''}`,
    scheduledOrdersEnabled: branch.restaurant.scheduledOrdersEnabled,
    selfPickupEnabled: branch.restaurant.selfPickupEnabled,
    dineInEnabled: branch.restaurant.dineInEnabled,
    reservationDiscountPct: branch.restaurant.reservationDiscountPct
  };

  // Which online gateway this restaurant is on. Resolved server-side because
  // the browser has no way to know, and it decides both the PaymentMethod the
  // form submits and the label the customer sees. Null (none that can take a payment now)
  // hides the online option — except on dev/demo, where the mock provider completes it
  // (paymentProvider() refuses the mock in production, so the option could never finish).
  const testMode = await inTestMode();
  const gateway = await checkoutGateway(branch.restaurantId, testMode);
  const mockAllowed = process.env.NODE_ENV !== 'production' || process.env.DEMO_MODE === 'true';
  const onlineAvailable = gateway !== null || mockAllowed;
  // Flavrly PG (experimental) is offered only to restaurants with an APPROVED request.
  const youpiEnabled = await youpiEnabledForRestaurant(branch.restaurantId);

  return (
    <div className="container py-8">
      <h1 className="display text-2xl font-semibold mb-4">Checkout</h1>
      {manyBranches && <p className="-mt-2 mb-4 text-sm text-muted-foreground">Ordering from branch: <span className="font-medium text-foreground" translate="no">{branch.name}, {branch.line1}, {branch.city}</span></p>}
      <CheckoutForm
        key={branch.id}
        branchId={branch.id}
        customerId={session.user.id}
        initialNotes={(sp.notes ?? '').slice(0, 500)}
        addresses={JSON.parse(JSON.stringify(addresses))}
        walletBalance={Number(wallet?.balance ?? 0)}
        loyaltyPoints={loyalty?.pointsBalance ?? 0}
        fulfillment={fulfillment}
        gateway={gateway}
        testMode={testMode}
        youpiEnabled={youpiEnabled}
        onlineAvailable={onlineAvailable}
        merchantName={branch.restaurant.name}
        notTakingOrders={branch.restaurant.status !== 'ACTIVE' ? 'This restaurant is not taking orders right now.' : ordering.open ? null : ordering.message}
        closedLabel={open.isOpen ? null : open.label}
      />
    </div>
  );
}
