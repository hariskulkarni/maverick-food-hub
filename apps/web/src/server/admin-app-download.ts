/** Who may download the Flavrly Admin app: signed-in staff, or the installed app's own link, which is good for ten minutes. */
import { auth } from './auth';
import { ADMIN_APP_ROLES } from './sessions';
import { signToken, verifyToken } from './signed-token';

const SCOPE = 'admin-app-download';
export const ADMIN_APP_FILE = '/api/app/admin/download';

export async function adminAppStaff(): Promise<boolean> {
  const role = (await auth())?.user?.role;
  return !!role && ADMIN_APP_ROLES.includes(role);
}
/** For the phone's browser, which has no session of its own. */
export const adminAppLink = async (base: string) => `${base}${ADMIN_APP_FILE}?token=${await signToken({ scope: SCOPE }, 600)}`;
export const mayDownloadAdminApp = async (token: string | null) => !!(await verifyToken(token, { scope: SCOPE })) || (await adminAppStaff());
