import { NextRequest } from 'next/server';
import { parseJsonBody } from '@/server/http/validate';
import { z } from 'zod';
import { prisma } from '@/server/db';
import { priceField } from '@/server/zod-helpers';
import { requireOwnedGroup, serializeOption } from '../../../variants/_helpers';

const Create = z.object({
  name: z.string().trim().min(1),
  priceDelta: priceField.optional(),
  isDefault: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
}).strict();

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; groupId: string }> }
) {
  const { id, groupId } = await params;
  const owned = await requireOwnedGroup(id, groupId);
  if ('error' in owned) return owned.error;
  const input = await parseJsonBody(req, Create);
  if (!input.ok) return input.response;
  const data = input.data;
  const option = await prisma.modifierOption.create({
    data: {
      modifierGroupId: owned.groupId,
      name: data.name,
      priceDelta: (data.priceDelta ?? 0) as any,
      isDefault: data.isDefault ?? false,
      isAvailable: data.isAvailable ?? true,
      sortOrder: data.sortOrder ?? 0,
    },
  });
  return Response.json(serializeOption(option));
}
