import { NextRequest } from 'next/server';
import { parseJsonBody } from '@/server/http/validate';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { Role } from '@prisma/client';
import { tenantAdminOrError } from '@/server/tenancy';
import { toIndianMobileE164 } from '@/server/phone';
import { findUserByPhone } from '@/server/user-lookup';
import { ridesFor, setRiderVehicle, PHONE_TAKEN_BY_ACCOUNT } from '@/server/restaurant-riders';
import { notify } from '@/server/notifications';
import { brand } from '@/lib/brand';
import { riderAgeProblem } from '@/lib/rider-age';
import { saveBirthDate } from '@/server/rider-birth-date';

const Body = z.object({ branchId: z.string(), dateOfBirth: z.string().max(10).optional() });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const { id } = await params;
  const input = await parseJsonBody(req, Body);
  if (!input.ok) return input.response;
  const { branchId } = input.data;

  const app = await prisma.riderApplication.findUnique({ where: { id } });
  if (!app || app.restaurantId !== restaurant.id) return new Response('Not found', { status: 404 });
  if (app.status !== 'PENDING') return new Response('Already reviewed', { status: 409 });

  const branch = await prisma.branch.findFirst({ where: { id: branchId, restaurantId: restaurant.id } });
  if (!branch) return new Response('Branch not in your restaurant', { status: 403 });

  const dateOfBirth = input.data.dateOfBirth || app.dateOfBirth?.toISOString().slice(0, 10);
  const ageProblem = riderAgeProblem(dateOfBirth);
  if (ageProblem || !dateOfBirth) return new Response(ageProblem, { status: 400 });

  // H24: the application form is public and proves nothing about the phone, so
  // approving one never changes an existing account's role, name or rider
  // profile. Only a new number, or a rider who already belongs to this
  // restaurant, can be approved here.
  const phone = toIndianMobileE164(app.phone);
  if (!phone) return new Response('This application has no valid Indian mobile number.', { status: 400 });
  const vehicle = { branchId, vehicleType: app.vehicleType, vehicleNumber: app.vehicleNumber };
  let user = await findUserByPhone(phone, Role.RIDER);
  if (user) {
    const own = await prisma.riderProfile.findFirst({ where: { userId: user.id, ...ridesFor(restaurant.id) }, select: { id: true } });
    if (user.role !== Role.RIDER || !own) return new Response(PHONE_TAKEN_BY_ACCOUNT, { status: 409 });
    await setRiderVehicle(own.id, vehicle);
    await saveBirthDate(own.id, dateOfBirth);
  } else {
    user = await prisma.user.create({ data: { phone, name: app.name, role: Role.RIDER } });
    await prisma.riderProfile.create({ data: { userId: user.id, ...vehicle, agreementVersion: app.agreementVersion, agreementAt: app.agreementAt, agreementLanguage: app.agreementLanguage, birthDate: { create: { dateOfBirth: new Date(`${dateOfBirth}T00:00:00Z`) } } } });
  }
  await prisma.riderApplication.update({
    where: { id },
    data: { status: 'APPROVED', reviewedAt: new Date() }
  });

  await notify.sms({
    to: app.phone,
    userId: user.id,
    template: 'rider.approved',
    body: `${brand.name}: You're approved to ride for ${restaurant.name}. Sign in at ${process.env.NEXTAUTH_URL ?? '/'}/rider/login`
  });

  return Response.json({ ok: true });
}
