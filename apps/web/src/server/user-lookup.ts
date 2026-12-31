/**
 * Account lookup by phone or email that also finds accounts stored before both
 * were normalised on write. New rows must be written in the canonical form.
 */
import type { Role } from '@prisma/client';
import { prisma } from './db';
import { legacyPhoneForms, toIndianMobileE164 } from './phone';

export function normalizeEmail(raw: string | null | undefined): string {
  return String(raw ?? '').trim().toLowerCase();
}

/** The canonical row wins; `prefer` picks the row with that role when two spellings of one number both exist. */
export async function findUserByPhone(raw: string, prefer?: Role) {
  const canonical = await prisma.user.findUnique({ where: { phone: toIndianMobileE164(raw) ?? raw } });
  if (canonical && (!prefer || canonical.role === prefer)) return canonical;
  const legacy = await prisma.user.findFirst({
    where: { phone: { in: legacyPhoneForms(raw) }, ...(prefer && canonical ? { role: prefer } : {}) },
    orderBy: { createdAt: 'asc' },
  });
  return legacy ?? canonical;
}

export async function findUserByEmail(raw: string) {
  const email = normalizeEmail(raw);
  if (!email) return null;
  const exact = await prisma.user.findUnique({ where: { email } });
  if (exact) return exact;
  // lower() and not Prisma's insensitive `equals`: that compiles to ILIKE, where "_" and "%" match other people's addresses.
  const [row] = await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE lower(email) = ${email} ORDER BY "createdAt" LIMIT 1`;
  return row ? prisma.user.findUnique({ where: { id: row.id } }) : null;
}

/**
 * True once: the first time its owner signs in to an account that staff made for a phone order.
 * That sign-in is the person's sign-up, so it gets what a new customer gets.
 */
export async function claimPhoneOrderAccount(userId: string): Promise<boolean> {
  const { count } = await prisma.user.updateMany({ where: { id: userId, createdByPhoneOrder: true }, data: { createdByPhoneOrder: false } });
  return count === 1;
}
