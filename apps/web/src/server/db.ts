import { PrismaClient } from '@prisma/client';

declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
}

/**
 * Prisma's default pool is 2 × CPUs + 1 = 5 on the server, which the polling boards and the
 * once-a-minute jobs can use up. `connection_limit` in DATABASE_URL still wins.
 */
export function withPoolSize(url: string | undefined): string | undefined {
  if (!url || /[?&]connection_limit=/.test(url)) return url;
  return `${url}${url.includes('?') ? '&' : '?'}connection_limit=15`;
}

export const prisma =
  global.__prisma ??
  new PrismaClient({
    datasourceUrl: withPoolSize(process.env.DATABASE_URL),
    // The default format prints the failing query's arguments (names, phones, hashes) into the logs.
    errorFormat: process.env.NODE_ENV === 'production' ? 'minimal' : 'colorless',
    log: process.env.NODE_ENV === 'production' ? ['error'] : ['warn', 'error']
  });

if (process.env.NODE_ENV !== 'production') global.__prisma = prisma;
