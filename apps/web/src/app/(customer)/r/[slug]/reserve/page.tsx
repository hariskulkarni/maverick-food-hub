/**
 * /r/[slug]/reserve — customer-facing "reserve a table" page.
 *
 * Server component: resolves the restaurant + active branch by slug, gates on
 * `dineInEnabled` (shows a friendly "not available" card when off), and hands
 * the dine-in config + auth state to the booking client. The actual
 * availability check + booking happen via the /api/r/[slug]/reservations API.
 */
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { auth } from '@/server/auth';
import { prisma } from '@/server/db';
import { MAX_DAYS_AHEAD } from '@/server/reservations';
import { resolveGatewayKey } from '@/server/payments';
import { Role } from '@prisma/client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { CalendarOff, ArrowLeft } from 'lucide-react';
import { branchChoices, customerBranches } from '@/server/customer-branch';
import { BranchPicker } from '../../../branch-picker';
import { movedOrNotFound } from '../page-data';
import { ReserveClient } from './reserve-client';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const r = await prisma.restaurant.findUnique({ where: { slug }, select: { name: true, status: true } });
  return { title: r?.status === 'ACTIVE' ? `Reserve a table · ${r.name}` : 'Reserve a table' };
}

export default async function ReservePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ branch?: string; depositFor?: string }> }) {
  const { slug } = await params;
  const { branch: wanted, depositFor } = await searchParams;

  const restaurant = await prisma.restaurant.findUnique({
    where: { slug },
    select: {
      id: true,
      name: true,
      status: true,
      dineInEnabled: true,
      reservationDeposit: true,
      reservationDiscountPct: true,
      reservationDurationMin: true,
    },
  });
  if (!restaurant) return movedOrNotFound(slug, '/reserve');
  if (restaurant.status !== 'ACTIVE') return notFound();

  const usable = await customerBranches(restaurant.id);
  if (wanted && !usable.some((b) => b.id === wanted)) redirect(`/r/${slug}/reserve${depositFor ? `?depositFor=${encodeURIComponent(depositFor)}` : ''}`);
  const branch = await prisma.branch.findFirst({
    where: { restaurantId: restaurant.id, isActive: true, ...(wanted ? { id: wanted } : {}) },
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true, line1: true, city: true },
  });
  if (!branch) return notFound();
  const branches = branchChoices(usable, branch);
  const menuHref = `/r/${slug}${branches.length ? `?branch=${branch.id}` : ''}`;

  const session = await auth();
  const isAuthedCustomer = Boolean(session?.user && session.user.role === Role.CUSTOMER);

  // Dine-in disabled → friendly message instead of the booking flow.
  if (!restaurant.dineInEnabled) {
    return (
      <div className="container max-w-2xl py-12">
        <Card className="border-dashed">
          <CardContent className="p-8 text-center space-y-3">
            <div className="mx-auto size-12 rounded-full bg-muted grid place-items-center">
              <CalendarOff className="size-6 text-muted-foreground" />
            </div>
            <h1 className="display text-2xl font-semibold">Reservations not available here</h1>
            <p className="text-sm text-muted-foreground">
              {restaurant.name} isn&apos;t taking dine-in table reservations right now. You can still
              order for delivery or pickup.
            </p>
            <Button asChild variant="outline" className="mt-2">
              <Link href={menuHref}><ArrowLeft className="size-4" /> Back to menu</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Razorpay deposits are off for launch, so only PhonePe (or the dev/demo mock) offers one online.
  const gateway = await resolveGatewayKey(restaurant.id);
  const mockAllowed = process.env.NODE_ENV !== 'production' || process.env.DEMO_MODE === 'true';
  const onlineDeposit = gateway === 'PHONEPE' || (gateway === null && mockAllowed);

  return (
    <div className="container max-w-2xl py-8 md:py-12">
      <div className="mb-6">
        <Link href={menuHref} className="text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
          <ArrowLeft className="size-4" /> Back to {restaurant.name}
        </Link>
        <h1 className="display text-3xl font-semibold tracking-tight mt-2">Reserve a table</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Book a table at {restaurant.name}{branch.city ? ` · ${branch.city}` : ''}.
        </p>
      </div>

      {branches.length > 0 && <div className="mb-6"><BranchPicker branches={branches} current={branch.id} forTable /></div>}

      <ReserveClient
        key={branch.id}
        slug={slug}
        branchId={branches.length ? branch.id : null}
        restaurantName={restaurant.name}
        isAuthedCustomer={isAuthedCustomer}
        onlineDeposit={onlineDeposit}
        depositAmount={Number(restaurant.reservationDeposit)}
        discountPct={restaurant.reservationDiscountPct}
        defaultDurationMin={restaurant.reservationDurationMin}
        maxDaysAhead={MAX_DAYS_AHEAD}
      />
    </div>
  );
}
