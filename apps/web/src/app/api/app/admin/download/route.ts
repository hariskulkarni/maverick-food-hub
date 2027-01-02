/** GET /api/app/admin/download — the live APK of the Flavrly Admin app (server/staff-app-download.ts). */
import { downloadRoute } from '@/server/staff-app-download';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = downloadRoute('admin');
