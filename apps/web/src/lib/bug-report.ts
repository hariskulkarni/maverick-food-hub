/** Shared by the "Report a bug" button, its API and the super admin page. No server imports. */
export const BUG_STATUSES = ['NEW', 'IN_PROGRESS', 'FIXED', 'CLOSED'] as const;
export type BugStatus = (typeof BUG_STATUSES)[number];
export const BUG_STATUS_LABEL: Record<BugStatus, string> = { NEW: 'New', IN_PROGRESS: 'In progress', FIXED: 'Fixed', CLOSED: 'Closed' };

export const BUG_AREAS = ['customer', 'restaurant', 'kitchen', 'platform', 'rider-web', 'rider-app'] as const;
export type BugArea = (typeof BUG_AREAS)[number];
export const BUG_AREA_LABEL: Record<BugArea, string> = {
  customer: 'Customer site', restaurant: 'Restaurant admin', kitchen: 'Kitchen', platform: 'Platform', 'rider-web': 'Rider website', 'rider-app': 'Rider app',
};

/** Reports and their pictures are deleted after this long, whatever their status. The privacy page states it. */
export const BUG_RETENTION_DAYS = 180;

export const BUG_PICTURE_MAX_BYTES = 5 * 1024 * 1024;

export function areaOfPath(path: string): BugArea {
  if (/^\/admin(\/|$)/.test(path)) return 'restaurant';
  if (/^\/kitchen(\/|$)/.test(path)) return 'kitchen';
  if (/^\/platform(\/|$)/.test(path)) return 'platform';
  if (/^\/rider(\/|$)/.test(path)) return 'rider-web';
  return 'customer';
}

/** Path only: no host, query or fragment, and no private link code (/trip/<code>, /feedback/<code>, /rv/<code>). */
export function scrubPath(url: string): string {
  let path = url;
  try {
    path = new URL(url, 'https://x').pathname;
  } catch {
    path = url.split(/[?#]/)[0]!;
  }
  return path
    .replace(/\/(trip|feedback|rv|review-requests|print)\/[^/]+/g, '/$1/[code]')
    .replace(/\/[A-Za-z0-9_-]{40,}(?=\/|$)/g, '/[code]')
    .slice(0, 300);
}
