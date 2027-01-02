/** GET ?format=csv|xlsx and the filters of /api/platform/kyc: the table of /platform/kyc as a file, for the staff app. Numbers stay masked. */
import { NextRequest } from 'next/server';
import { GET as kycQueue } from '@/app/api/platform/kyc/route';
import { istDayKey } from '@/lib/ist';
import { csvResponse } from '@/server/reports/csv';
import { xlsxResponse } from '@/server/reports/xlsx';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEADERS = ['Submitted', 'Rider', 'Phone', 'Type', 'Status', 'Number', 'Expires', 'Reviewed by', 'Reviewed at', 'Rejection reason'];
interface Doc {
  submittedAt: string; type: string; status: string; numberMasked: string; expiresOn: string | null; reviewedBy: string | null; reviewedAt: string | null; rejectionReason: string | null;
  rider: { user: { name: string | null; phone: string | null } };
}

export async function GET(req: NextRequest) {
  // The gate and the filters are those of the queue itself.
  const answer = await kycQueue(req);
  if (!answer.ok) return answer;
  const { documents } = (await answer.json()) as { documents: Doc[] };
  const rows = documents
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
    .map((d) => [d.submittedAt, d.rider.user.name, d.rider.user.phone, d.type, d.status, d.numberMasked, d.expiresOn, d.reviewedBy, d.reviewedAt, d.rejectionReason]);
  const filename = `flavrly-kyc-${istDayKey()}`;
  return req.nextUrl.searchParams.get('format') === 'xlsx'
    ? xlsxResponse({ title: 'Rider documents', headers: HEADERS, rows, filename: `${filename}.xlsx` })
    : csvResponse({ headers: HEADERS, rows, filename: `${filename}.csv` });
}
