import { NextRequest } from 'next/server';
import { exportMenuWorkbook } from '@/server/menu-io';
import { xlsxResponse } from '../_tenant';
import { withBranch } from '../import/_helpers';

/**
 * GET /api/admin/menu/export[?branchId=…][&categories=id,id][&blank=1]
 * The menu of a branch as a workbook: all of it, some categories, or empty rows for them.
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  return withBranch(q.get('branchId'), async ({ branchId }) => {
    const blank = q.get('blank') === '1';
    const categoryIds = q.get('categories')?.split(',').filter(Boolean);
    return xlsxResponse(await exportMenuWorkbook(branchId, { categoryIds, blank }), blank ? 'flavrly-menu-to-fill-in.xlsx' : 'flavrly-menu.xlsx');
  });
}
