/**
 * Super-admin: Signup Bonus configuration screen (server entry).
 *
 * Loads the singleton config + a rolling 30-day issuance summary (grants
 * issued, total credited, total revoked, abuse-refusal flag count) and hands
 * everything to the client editor. The config row is created on first read
 * so the editor always has defaults to render.
 */
import { loadSignupBonusScreen } from '@/server/signup-bonus-screen';
import { requireSuperAdmin } from '@/server/tenancy';
import { SignupBonusClient } from './signup-bonus-client';

export const metadata = { title: 'Platform · Signup bonus' };
export const dynamic = 'force-dynamic';

export default async function PlatformSignupBonusPage() {
  await requireSuperAdmin();
  return <SignupBonusClient {...await loadSignupBonusScreen()} />;
}
