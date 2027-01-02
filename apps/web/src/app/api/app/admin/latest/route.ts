/** GET /api/app/admin/latest — update check of the Flavrly Admin app (server/staff-app-download.ts). */
import { latestRoute } from '@/server/staff-app-download';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = latestRoute('admin');
