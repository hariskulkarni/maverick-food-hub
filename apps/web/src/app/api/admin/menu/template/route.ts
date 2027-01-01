import { NextRequest } from 'next/server';
import { buildTemplateWorkbook } from '@/server/menu-io';
import { xlsxResponse } from '../_tenant';
import { withBranch } from '../import/_helpers';

/**
 * GET /api/admin/menu/template[?prefill=indian]
 * Returns a blank import template, or one pre-filled with the Indian catalog
 * when `?prefill=indian`, as an .xlsx attachment.
 */
export async function GET(req: NextRequest) {
  const prefill = req.nextUrl.searchParams.get('prefill') === 'indian';
  return withBranch(null, async () => xlsxResponse(await buildTemplateWorkbook(prefill), 'flavrly-menu-template.xlsx'));
}
