import { NextRequest } from 'next/server';
import { prisma } from '@/server/db';
import { Role } from '@prisma/client';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { requestMeta } from '@/server/http/client-ip';
import { toIndianMobileE164 } from '@/server/phone';
import { findUserByPhone } from '@/server/user-lookup';
import { notify } from '@/server/notifications';
import { brand } from '@/lib/brand';
import { riderAgeProblem } from '@/lib/rider-age';
import { z } from 'zod';

/** Staff may correct the date from the ID document. */
const Body = z.object({ dateOfBirth: z.string().max(10).optional() });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSuperAdminApi();
  if (session instanceof Response) return session;
  const { id } = await params;
  const app = await prisma.riderApplication.findUnique({ where: { id } });
  if (!app) return new Response('Not found', { status: 404 });
  if (app.status !== 'PENDING') return new Response('Already reviewed', { status: 409 });

  const body = Body.safeParse(await req.json().catch(() => ({})));
  const dateOfBirth = (body.data?.dateOfBirth || app.dateOfBirth?.toISOString().slice(0, 10)) ?? null;
  const ageProblem = riderAgeProblem(dateOfBirth);
  if (ageProblem) return new Response(ageProblem, { status: 400 });

  // The application form is public and proves nothing about the phone, so
  // approving one only ever creates a new account. It never changes one.
  const phone = toIndianMobileE164(app.phone);
  if (!phone) return new Response('This application has no valid Indian mobile number.', { status: 400 });
  if (await findUserByPhone(phone)) {
    return new Response('That number already has a Flavrly account, so this application cannot be approved. Ask the person to apply with another number.', { status: 409 });
  }
  const user = await prisma.user.create({ data: { phone, name: app.name, role: Role.RIDER } });
  await prisma.riderProfile.create({
    data: { userId: user.id, branchId: null, vehicleType: app.vehicleType, vehicleNumber: app.vehicleNumber, approvedById: session.user.id, approvedAt: new Date(), agreementVersion: app.agreementVersion, agreementAt: app.agreementAt, agreementLanguage: app.agreementLanguage, birthDate: { create: { dateOfBirth: new Date(`${dateOfBirth}T00:00:00Z`) } } }
  });
  await prisma.riderApplication.update({ where: { id }, data: { status: 'APPROVED', reviewedAt: new Date(), reviewedById: session.user.id } });

  await audit('rider.application.approve', {
    actorId: session.user.id,
    actorRole: session.user.role,
    entityType: 'RiderApplication',
    entityId: id,
    ...requestMeta(req.headers),
    after: { userId: user.id },
  });

  await notify.sms({
    to: phone, userId: user.id, template: 'rider.approved',
    body: `${brand.name}: You're approved to ride on the platform. Sign in at ${process.env.NEXTAUTH_URL ?? '/'}/rider/login and toggle ONLINE to start claiming orders.`
  });
  return Response.json({ ok: true });
}
