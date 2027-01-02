export const QR_LIST = '/api/app/admin/reports/platform/qr';
export interface QrList {
  totals: { scans: number; active: number; missing: number };
  restaurants: { id: string; name: string; slug: string; scans: number; missing: boolean; codes: number; branches: { id: string; name: string; city: string | null; hasQr: boolean }[] }[];
}
/** GET /api/platform/restaurants/[id]/qr. `qrPng` is a picture as a data address. */
export interface Qr { id: string; code: string; type: 'RESTAURANT' | 'BRANCH' | 'TABLE' | 'CAMPAIGN'; branchId: string | null; campaignName: string | null; scanCount: number; isActive: boolean; url: string; qrPng: string }
export const QR_TYPE: Record<Qr['type'], string> = { RESTAURANT: 'Restaurant', BRANCH: 'Branch', TABLE: 'Table', CAMPAIGN: 'Campaign' };
