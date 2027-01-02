/** GET /api/app/kitchen/session — who is signed in to the Flavrly Kitchen app, for which branches, and how their kitchen is set up. */
import { forbidden } from '@/server/api-auth';
import { kitchenScope, noStore, requireKitchen, tabletEnds } from '@/server/kitchen-app';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await requireKitchen();
  if (session instanceof Response) return session;
  const { id, name, email } = session.user;
  const [scope, ends] = await Promise.all([kitchenScope(id), tabletEnds(session.sid)]);
  if (!scope) return forbidden('This login has no restaurant that is open for work. Ask your restaurant admin.');
  return noStore({ id, name: name ?? null, email: email ?? null, restaurants: scope.restaurants, settings: scope.settings, ends });
}
