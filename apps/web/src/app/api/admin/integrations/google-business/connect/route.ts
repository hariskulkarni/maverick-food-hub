import { NextRequest } from 'next/server';
import { tenantAdminOrError } from '@/server/tenancy';
import { getOAuthUrl } from '@/server/reviews/google-business';
import { signState } from '@/server/reviews/oauth-state';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const restaurant = await tenantAdminOrError(req.nextUrl.searchParams.get('restaurantId'));
  if (restaurant instanceof Response) return restaurant;
  if (!process.env.GOOGLE_OAUTH_CLIENT_ID) return Response.json({ error: 'Google Business Profile is not set up on this platform yet.' }, { status: 503 });
  return Response.redirect(getOAuthUrl(signState(restaurant.id)), 302);
}
