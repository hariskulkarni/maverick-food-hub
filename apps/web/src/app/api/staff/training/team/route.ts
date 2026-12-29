/**
 * GET /api/staff/training/team[?format=csv] — restaurant ADMIN only: training
 * status of the staff linked to the admin's CURRENT restaurant (tenancy via
 * tenantAdminOrError()); never other restaurants, never riders.
 */
import { NextRequest } from 'next/server';
import { tenantAdminOrError } from '@/server/tenancy';
import { buildTrainingReport, reportToCsv } from '@/server/training/report';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  // The role in THIS restaurant decides, not the account role.
  const restaurant = await tenantAdminOrError();
  if (restaurant instanceof Response) return restaurant;
  const report = await buildTrainingReport({ audiences: ['KITCHEN', 'RESTAURANT_ADMIN'], restaurantId: restaurant.id });
  if (req.nextUrl.searchParams.get('format') === 'csv') {
    return new Response(reportToCsv(report), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="team-training-${report.generatedAt.slice(0, 10)}.csv"`,
      },
    });
  }
  return Response.json(report);
}
