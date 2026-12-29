/**
 * GET /api/platform/restaurants/[id]/qr   — list every QR for a restaurant
 * POST                                     — create a new QR
 *
 * The `code` is an 8-char nanoid slug; we collision-retry up to 5 times
 * which is cosmically unlikely at this length but cheap to defend against.
 */
import { NextRequest } from 'next/server';
import { parseJsonBody } from '@/server/http/validate';
import { z } from 'zod';
import { customAlphabet } from 'nanoid';
import { prisma } from '@/server/db';
import { requireSuperAdminApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { requestMeta } from '@/server/http/client-ip';
import { QrType } from '@prisma/client';
import { qrPngDataUrl, qrScanUrl } from '@/server/qr-image';

const nano = customAlphabet('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 8);

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const rows = await prisma.qrCode.findMany({
    where: { restaurantId: id },
    orderBy: { createdAt: 'desc' }
  });
  const qrs = await Promise.all(
    rows.map(async (q) => {
      const url = qrScanUrl(q.code);
      return { ...q, url, qrPng: await qrPngDataUrl(url) };
    })
  );
  return Response.json({ qrs });
}

const PostBody = z.object({
  type: z.nativeEnum(QrType),
  branchId: z.string().optional(),
  tableId: z.string().optional(),
  campaignName: z.string().max(80).optional()
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireSuperAdminApi();
  if (gate instanceof Response) return gate;
  const { id } = await params;
  const input = await parseJsonBody(req, PostBody);
  if (!input.ok) return input.response;
  const body = input.data;

  // Verify the restaurant exists before we mint a code.
  const restaurant = await prisma.restaurant.findUnique({ where: { id }, select: { id: true } });
  if (!restaurant) return new Response('Restaurant not found', { status: 404 });

  // A code must not open another restaurant's branch or table.
  if (body.branchId && !(await prisma.branch.count({ where: { id: body.branchId, restaurantId: id } }))) {
    return new Response('That branch is not part of this restaurant', { status: 400 });
  }
  if (body.tableId && !(await prisma.restaurantTable.count({ where: { id: body.tableId, branch: { restaurantId: id } } }))) {
    return new Response('That table is not part of this restaurant', { status: 400 });
  }

  let qr;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = nano();
    try {
      qr = await prisma.qrCode.create({
        data: {
          code,
          restaurantId: id,
          type: body.type,
          branchId: body.branchId,
          tableId: body.tableId,
          campaignName: body.campaignName
        }
      });
      break;
    } catch {
      // unique-constraint collision — retry
    }
  }
  if (!qr) return new Response('Failed to generate code', { status: 500 });
  await audit('platform.qr.create', {
    actorId: gate.user.id,
    actorRole: gate.user.role,
    restaurantId: id,
    entityType: 'QrCode',
    entityId: qr.id,
    ...requestMeta(req.headers),
    after: { code: qr.code, type: qr.type, branchId: qr.branchId, tableId: qr.tableId },
  });
  const url = qrScanUrl(qr.code);
  return Response.json({ qr: { ...qr, url, qrPng: await qrPngDataUrl(url) } });
}
