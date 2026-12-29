/** Row level security and the append-only audit log, against the real migrations. */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { prisma } from '@/server/db';

class Rollback extends Error {}

describe('row level security', () => {
  it('is on for every table, and never forced (forcing it would hide all rows from the app)', async () => {
    const wrong = await prisma.$queryRaw<{ name: string }[]>`
      SELECT relname AS name FROM pg_class
      WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p') AND (NOT relrowsecurity OR relforcerowsecurity)`;
    // A new table needs ALTER TABLE "X" ENABLE ROW LEVEL SECURITY in its migration.
    expect(wrong).toEqual([]);
  });

  it('gives another role no rows, even one with SELECT and INSERT rights, while the app still sees them', async () => {
    const email = `rls-${randomUUID()}@example.test`;
    await prisma.user.create({ data: { email } });
    const role = `ci_rls_${randomUUID().slice(0, 8)}`;
    // Roles belong to the whole server, so everything here is rolled back.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`CREATE ROLE ${role}`);
      await tx.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${role}`);
      await tx.$executeRawUnsafe(`GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA public TO ${role}`);
      await tx.$executeRawUnsafe(`SET LOCAL ROLE ${role}`);
      expect(await tx.user.count()).toBe(0);
      await tx.$executeRawUnsafe('SAVEPOINT s');
      await expect(tx.platformFlag.create({ data: { key: role, value: {} } })).rejects.toThrow(/row-level security/);
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT s');
      await tx.$executeRawUnsafe('RESET ROLE');
      expect(await tx.user.count({ where: { email } })).toBe(1);
      throw new Rollback();
    }).catch((e) => { if (!(e instanceof Rollback)) throw e; });
    expect(await prisma.user.count({ where: { email } })).toBe(1);
  });
});

describe('audit log', () => {
  it('can be added to but not changed or deleted', async () => {
    const row = await prisma.auditLog.create({ data: { action: 'test.append', entityType: 'Test' } });
    await expect(prisma.auditLog.update({ where: { id: row.id }, data: { action: 'test.changed' } })).rejects.toThrow(/append-only/);
    await expect(prisma.auditLog.deleteMany({ where: { id: row.id } })).rejects.toThrow(/append-only/);
    expect((await prisma.auditLog.findUniqueOrThrow({ where: { id: row.id } })).action).toBe('test.append');
  });
});
