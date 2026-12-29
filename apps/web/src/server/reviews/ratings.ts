import { prisma } from '@/server/db';

export interface RatingSummary { average: string; count: number }

/**
 * Real star rating per restaurant: the plain average of published in-app ratings and synced
 * Google reviews, the same figures the reviews section shows. A restaurant with no ratings has no entry.
 */
export async function loadRatings(): Promise<Map<string, RatingSummary>> {
  const rows = await prisma.$queryRaw<{ restaurantId: string; average: number; count: number }[]>`
    SELECT "restaurantId", AVG(rating)::float8 AS average, COUNT(*)::int AS count
    FROM (
      SELECT b."restaurantId", f."overallRating" AS rating
      FROM "OrderFeedback" f
      JOIN "Order" o ON o.id = f."orderId"
      JOIN "Branch" b ON b.id = o."branchId"
      WHERE f."overallRating" IS NOT NULL AND f."moderationStatus" = 'PUBLISHED'
      UNION ALL
      SELECT "restaurantId", rating FROM "GoogleReview"
    ) r
    GROUP BY "restaurantId"`;
  return new Map(rows.map((r) => [r.restaurantId, { average: r.average.toFixed(1), count: r.count }]));
}
