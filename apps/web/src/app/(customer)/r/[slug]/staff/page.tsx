import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { PORTAL_HOST, hostSplitActive } from '@/server/hosts';

/**
 * Old per-restaurant staff sign-in. It had no authenticator step, so every try
 * failed and counted towards locking the account; /login has the full flow.
 */
export default async function RestaurantStaffLoginPage() {
  const split = hostSplitActive((await headers()).get('host'));
  redirect(`${split ? `https://${PORTAL_HOST}` : ''}/login?role=staff`);
}
