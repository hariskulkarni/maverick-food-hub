/**
 * GET /api/staff/training/team[?format=csv|xlsx] — restaurant ADMIN only: training
 * status of the staff linked to the admin's CURRENT restaurant (tenancy via
 * tenantAdminOrError()); never other restaurants, never riders.
 */
import { NextRequest } from 'next/server';
import { tenantAdminOrError } from '@/server/tenancy';
import { istDayKey } from '@/lib/ist';
import { xlsxResponse } from '@/server/reports/xlsx';
import { buildTrainingReport, reportTable, reportToCsv } from '@/server/training/report';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  // The role in THIS restaurant decides, not the account role.
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const report = await buildTrainingReport({ audiences: ['KITCHEN', 'RESTAURANT_ADMIN'], restaurantId: restaurant.id });
  const format = req.nextUrl.searchParams.get('format');
  const name = `flavrly-team-training-${istDayKey()}`;
  if (format === 'xlsx') return xlsxResponse({ title: 'Team training', owner: restaurant.name, ...reportTable(report), filename: `${name}.xlsx` });
  if (format === 'csv') {
    return new Response(reportToCsv(report), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${name}.csv"`,
      },
    });
  }
  return Response.json(report);
}
