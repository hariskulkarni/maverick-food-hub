import { auth } from '@/server/rider-auth';
import { prisma } from '@/server/db';
import { isDemoMode } from '@/lib/demo';
import { staffCustomerName } from '@/lib/phone-order';
import { maskPhone } from '@/server/telephony/phone';
import { isTestCode } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await auth();
  if (session?.user.role !== 'RIDER') return new Response('Forbidden', { status: 403 });
  const profile = await prisma.riderProfile.findUnique({ where: { userId: session.user.id } });
  if (!profile) return Response.json([]);
  const list = await prisma.riderAssignment.findMany({
    where: { riderId: profile.id, status: { in: ['PENDING', 'ACCEPTED', 'PICKED_UP'] } },
    include: {
      order: {
        select: {
          id: true,
          code: true,
          status: true,
          total: true,
          currency: true,
          customerNotes: true,
          paymentMethod: true,
          // A cash order the customer has paid online after all: nothing to collect.
          payments: { where: { status: 'CAPTURED' }, select: { id: true }, take: 1 },
          deliveryOtp: true,
          placedAt: true,
          items: { select: { id: true, name: true, quantity: true } },
          // P0-3: only what the rider needs to reach the customer — never the
          // full User row (passwordHash, totpSecret, email, …). The phone is
          // read ONLY to build the masked "+91 ******12" hint below; riders
          // call through POST …/call-customer (masked via Exotel).
          source: true,
          phoneOrder: { select: { callerName: true } },
          customer: { select: { id: true, name: true, phone: true } },
          address: {
            select: { line1: true, line2: true, city: true, latitude: true, longitude: true, landmark: true, floor: true, instructions: true },
          },
          // Include the branch's restaurant so each assignment carries the
          // SOURCE restaurant the rider must collect from — critical once
          // riders are shared across a group and a rider's active deliveries
          // can span several restaurants.
          branch: {
            select: {
              id: true, name: true, latitude: true, longitude: true, line1: true, city: true,
              restaurant: { select: { id: true, name: true } },
            },
          }
        }
      }
    },
    orderBy: { assignedAt: 'asc' }
  });

  // Surface the source restaurant name/id on each order's branch so the native
  // app can show "which restaurant" prominently. (Prisma already nests it under
  // branch.restaurant; we keep the shape flat-and-explicit for the client.)
  // The hand-over code is the customer's proof of receipt — the rider must get
  // it FROM the customer, so it is only exposed on demo deployments (where the
  // app shows a "DEMO MODE" hint for walkthroughs).
  const demo = isDemoMode();
  const out = list.map(({ order: { payments, ...order }, ...a }) => ({
    ...a,
    order: {
      ...order,
      // The installed app shows this note on the delivery page and knows nothing of test orders. It has no language here.
      customerNotes: isTestCode(order.code) ? ['TEST ORDER: no real money. ఇది టెస్ట్ ఆర్డర్, నిజమైన డబ్బు కాదు.', order.customerNotes].filter(Boolean).join('\n') : order.customerNotes,
      paidOnline: order.paymentMethod !== 'COD' || payments.length > 0,
      deliveryOtp: demo ? order.deliveryOtp : null,
      // Never the real number — name + masked hint only (masked calling).
      customer: order.customer
        ? { id: order.customer.id, name: staffCustomerName(order), maskedPhone: maskPhone(order.customer.phone) }
        : null,
      branch: order.branch
        ? {
            ...order.branch,
            restaurantId: order.branch.restaurant?.id ?? null,
            restaurantName: order.branch.restaurant?.name ?? null
          }
        : order.branch
    }
  }));
  return Response.json(out);
}
