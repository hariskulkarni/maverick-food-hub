/** GET /api/app/kitchen/latest — update check of the Flavrly Kitchen app (server/staff-app-download.ts). */
import { latestRoute } from '@/server/staff-app-download';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = latestRoute('kitchen');
