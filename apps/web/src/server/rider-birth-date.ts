/** Date of birth of a rider. It is never written to the audit log, a list or an export. */
import { riderAgeProblem } from '@/lib/rider-age';
import { prisma } from './db';

const column = (day: string) => new Date(`${day}T00:00:00Z`);

export const saveBirthDate = (riderId: string, day: string) =>
  prisma.riderBirthDate.upsert({ where: { riderId }, create: { riderId, dateOfBirth: column(day) }, update: { dateOfBirth: column(day) } });

export async function birthDateOf(riderId: string): Promise<string | null> {
  const row = await prisma.riderBirthDate.findUnique({ where: { riderId }, select: { dateOfBirth: true } });
  return row?.dateOfBirth.toISOString().slice(0, 10) ?? null;
}

/** Before any approval: saves a date that staff read from the ID document. Returns why the approval is refused, or null. */
export async function confirmRiderAge(riderId: string, entered?: string): Promise<string | null> {
  const problem = riderAgeProblem(entered ?? (await birthDateOf(riderId)));
  if (!problem && entered) await saveBirthDate(riderId, entered);
  return problem;
}
