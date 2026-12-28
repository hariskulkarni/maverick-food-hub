import { auth } from '../auth';
import { tenantAdminOrError } from '../tenancy';
import { TestModeError } from './test-mode';

/** Gate for the Test Mode routes: the active restaurant's admin, or a super admin naming one with ?restaurantId=. */
export async function withTestMode(req: Request, run: (a: { restaurantId: string; userId?: string }) => Promise<unknown>): Promise<Response> {
  const restaurant = await tenantAdminOrError(new URL(req.url).searchParams.get('restaurantId'));
  if (restaurant instanceof Response) return restaurant;
  const session = await auth();
  try {
    return Response.json(await run({ restaurantId: restaurant.id, userId: session?.user?.id }));
  } catch (e) {
    if (e instanceof TestModeError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}

/** The parsed body, or a readable refusal. */
export async function readBody<T>(req: Request, schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false } }): Promise<T> {
  const r = schema.safeParse(await req.json().catch(() => null));
  if (!r.success) throw new TestModeError('Some details are missing or not valid. Check them and try again.');
  return r.data;
}
