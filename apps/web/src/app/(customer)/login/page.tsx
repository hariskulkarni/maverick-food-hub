import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { LoginClient, type LoginRole } from './login-client';
import { prisma } from '@/server/db';
import { PORTAL_HOST, isPortalHost, hostSplitActive } from '@/server/hosts';
import { safeNextPath } from '@/lib/onboarding';

export const metadata = { title: 'Sign in' };

const VALID_ROLES: LoginRole[] = ['customer', 'staff', 'super'];

/**
 * Central /login page. Server component — fetches platform stats for the
 * marketing panel (restaurants live + distinct cuisines) and hands them to
 * the client component along with the parsed `?next=` / `?role=` query
 * params. All interactive state (role selection, form state, routing) lives
 * inside <LoginClient>.
 */
export default async function LoginPage({
  searchParams
}: {
  searchParams: Promise<{ next?: string; role?: string; mode?: string }>;
}) {
  const sp = await searchParams;

  // Which surface is this? On flavrly.in only customers sign in; on
  // portal.flavrly.in only staff + super. On localhost / raw IP the split is
  // inactive, so all roles show (unchanged dev behaviour).
  const host = (await headers()).get('host');
  const surface: 'customer' | 'portal' | 'all' =
    !hostSplitActive(host) ? 'all' : isPortalHost(host) ? 'portal' : 'customer';

  let role: LoginRole = VALID_ROLES.includes(sp.role as LoginRole)
    ? (sp.role as LoginRole)
    : sp.mode === 'admin' ? 'staff' : 'customer';
  // Staff links on the customer site, and in emails: staff sign in on the portal.
  if (surface === 'customer' && role !== 'customer') {
    const next = safeNextPath(sp.next);
    redirect(`https://${PORTAL_HOST}/login?role=${role}${next ? `&next=${encodeURIComponent(next)}` : ''}`);
  }
  // Clamp the requested role to what this surface allows.
  if (surface === 'portal' && role === 'customer') role = 'staff';

  const [restaurantsLive, distinctCuisines] = await Promise.all([
    prisma.restaurant.count({ where: { status: 'ACTIVE' } }),
    prisma.restaurant.findMany({
      where: { status: 'ACTIVE', cuisine: { not: null } },
      distinct: ['cuisine'],
      select: { cuisine: true }
    })
  ]);

  const cuisinesCount = distinctCuisines.filter((r) => !!r.cuisine).length;

  return (
    <LoginClient
      next={safeNextPath(sp.next) ?? undefined}
      initialRole={role}
      surface={surface}
      restaurantsLive={restaurantsLive}
      cuisinesCount={cuisinesCount}
      googleEnabled={Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)}
    />
  );
}
