/** "New" until the first customer rating (server/active-rider.ts earnedRating). */
export const ratingText = (rating: number | null | undefined): string => (rating == null ? 'New' : `⭐ ${rating.toFixed(1)}`);
