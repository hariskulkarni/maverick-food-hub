/** One restaurant of GET /api/admin/phone-orders/restaurants. */
export interface Restaurant { id: string; name: string; branches: { id: string; name: string; city: string }[] }

/** Every typed word must be in the name, a branch or a city. */
export function findRestaurants(all: Restaurant[], query: string): Restaurant[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return all.filter((r) => {
    const text = [r.name, ...r.branches.flatMap((b) => [b.name, b.city])].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
