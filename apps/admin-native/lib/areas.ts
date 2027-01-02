/** Every area of the app, once: the side menu, the tabs and the standard quick actions come from here. Add an area when its screen exists. */
// Nothing is imported here: the tests of apps/web read this file without the packages of the app.
export type BadgeKey = 'orders' | 'approvals' | 'live' | 'riders' | 'menu' | 'more';
export type GroupId = 'daily' | 'menu' | 'riders' | 'restaurants' | 'app';
interface Entry {
  id: string; title: string; icon: string; to: string; group: GroupId;
  /** The capability that opens the page on the website (PLATFORM_PAGE_GATES). The server decides in any case. */
  needs?: string;
  /** Short name on the tab bar; without it the area is only in the side menu. */
  tab?: string;
  badge?: BadgeKey;
  /** Other words a person may search for. */
  words?: string;
}
export const GROUPS: Record<GroupId, string> = { daily: 'Every day', menu: 'Menu tools', riders: 'Riders', restaurants: 'Restaurants', app: 'App' };

const RESTAURANT = [
  { id: 'home', title: 'Home', icon: 'home-outline', to: '/r/home', group: 'daily', tab: 'Home', words: 'dashboard sales today' },
  { id: 'orders', title: 'Orders', icon: 'receipt-outline', to: '/r/orders', group: 'daily', tab: 'Orders', badge: 'orders', words: 'accept cook kitchen' },
  { id: 'menu', title: 'Menu', icon: 'restaurant-outline', to: '/r/menu', group: 'daily', tab: 'Menu', badge: 'menu', words: 'dish price sold out' },
  { id: 'live', title: 'Live map', icon: 'map-outline', to: '/r/riders', group: 'daily', tab: 'Riders', badge: 'riders', words: 'rider tracking delivery' },
  { id: 'branches', title: 'Branches', icon: 'business-outline', to: '/r/branches', group: 'daily', words: 'pause resume busy open close' },
  { id: 'categories', title: 'Categories', icon: 'albums-outline', to: '/r/menu/categories', group: 'menu' },
  { id: 'add-many', title: 'Add many dishes', icon: 'duplicate-outline', to: '/r/menu/add-many', group: 'menu' },
  { id: 'photos', title: 'Add many photos', icon: 'images-outline', to: '/r/menu/photos', group: 'menu', words: 'picture image' },
  { id: 'addons', title: 'Add-ons for many dishes', icon: 'add-circle-outline', to: '/r/menu/addons', group: 'menu', words: 'extra topping' },
  { id: 'import', title: 'Upload a menu', icon: 'cloud-upload-outline', to: '/r/menu/import', group: 'menu', words: 'import excel file' },
  { id: 'download', title: 'Download the menu', icon: 'cloud-download-outline', to: '/r/menu/download', group: 'menu', words: 'export excel file' },
  { id: 'copy', title: 'Copy to other outlets', icon: 'copy-outline', to: '/r/menu/copy', group: 'menu' },
  { id: 'history', title: 'History and undo', icon: 'arrow-undo-outline', to: '/r/menu/history', group: 'menu' },
  { id: 'mine', title: 'My riders', icon: 'people-outline', to: '/r/riders/mine', group: 'riders', words: 'add rider own' },
  { id: 'dispatch', title: 'How orders find a rider', icon: 'git-branch-outline', to: '/r/riders/dispatch', group: 'riders', words: 'dispatch assign settings' },
  { id: 'sos', title: 'Rider safety', icon: 'shield-checkmark-outline', to: '/r/riders/sos', group: 'riders', words: 'sos help' },
] as const satisfies Entry[];
const PLATFORM = [
  { id: 'home', title: 'Home', icon: 'home-outline', to: '/p/home', group: 'daily', tab: 'Home', words: 'dashboard overview' },
  { id: 'orders', title: 'All orders', icon: 'receipt-outline', to: '/p/orders', group: 'daily', tab: 'Orders', badge: 'orders', needs: 'ops:read', words: 'customer phone code' },
  { id: 'attention', title: 'Orders that need help', icon: 'alert-circle-outline', to: '/p/orders/attention', group: 'daily', needs: 'ops:read', words: 'late stuck needs attention' },
  { id: 'approvals', title: 'Approvals', icon: 'checkmark-done-circle-outline', to: '/p/approvals', group: 'daily', tab: 'Approvals', badge: 'approvals', needs: 'ops:write', words: 'request' },
  { id: 'live', title: 'Live map', icon: 'map-outline', to: '/p/live', group: 'daily', tab: 'Live', badge: 'live', needs: 'ops:read', words: 'rider tracking delivery' },
  { id: 'restaurants', title: 'Restaurants', icon: 'storefront-outline', to: '/p/restaurants', group: 'restaurants', needs: 'restaurants:read', words: 'suspend pause owner' },
  { id: 'riders', title: 'Riders', icon: 'people-outline', to: '/p/riders', group: 'riders', badge: 'riders', needs: 'riders:read', words: 'approve documents' },
  { id: 'applications', title: 'People who want to ride', icon: 'person-add-outline', to: '/p/riders/applications', group: 'riders', needs: 'riders:read', words: 'application sign up' },
  { id: 'sos', title: 'SOS alerts', icon: 'shield-checkmark-outline', to: '/p/riders/sos', group: 'riders', needs: 'riders:read', words: 'safety help' },
] as const satisfies Entry[];
const both = (root: string) => [
  { id: 'alerts', title: 'Alerts', icon: 'notifications-outline', to: '/alerts', group: 'app', words: 'sound ring notification' },
  { id: 'account', title: 'Account and settings', icon: 'person-circle-outline', to: `${root}/more`, group: 'app', tab: 'Account', words: 'language lock sign out profile version' },
] as const satisfies Entry[];
/** The icon as a literal, so the app's own typecheck refuses a name that the icon font does not have. */
export type Area = Entry & { icon: (typeof RESTAURANT | typeof PLATFORM | ReturnType<typeof both>)[number]['icon'] };

type Who = { role: string; can: string[] };
export function areasFor(me: Who): Area[] {
  const all: Area[] = me.role === 'ADMIN' ? [...RESTAURANT, ...both('/r')] : [...PLATFORM, ...both('/p')];
  return all.filter((a) => !a.needs || me.can.includes(a.needs));
}

/** The area of an open screen: "/r/menu/dish" belongs to the menu, "/r/menu/copy" is an area of its own. */
export const areaOf = (path: string, areas: Area[]) =>
  areas.filter((a) => path === a.to || path.startsWith(`${a.to}/`)).sort((a, b) => b.to.length - a.to.length)[0];

/** Every typed word must be in the title, in the title as it shows, or in the other words of the area. */
export function searchAreas(areas: Area[], q: string, shown: (title: string) => string = (x) => x): Area[] {
  const typed = q.normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean);
  return areas.filter((a) => {
    const text = `${a.title} ${shown(a.title)} ${a.tab ?? ''} ${GROUPS[a.group]} ${shown(GROUPS[a.group])} ${a.words ?? ''}`.normalize('NFC').toLowerCase();
    return typed.every((w) => text.includes(w));
  });
}

export const togglePin = (pins: string[], id: string) => (pins.includes(id) ? pins.filter((p) => p !== id) : [...pins, id]);
/** In the order they were pinned. A pin of an area that this account no longer has does not show. */
export const pinned = (areas: Area[], pins: string[]) => pins.flatMap((id) => areas.find((a) => a.id === id) ?? []);
export function readPins(saved: string | null): string[] {
  try {
    const v: unknown = JSON.parse(saved ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch { return []; }
}

const QUICK = [
  { role: 'r', label: 'Pause or resume a branch', icon: 'pause-circle-outline', to: '/r/branches', area: 'branches' },
  { role: 'r', label: 'New dish', icon: 'add', to: '/r/menu/dish', area: 'menu' },
  { role: 'r', label: 'Mark a dish sold out', icon: 'remove-circle-outline', to: '/r/menu', area: 'menu' },
  { role: 'r', label: 'Live map', icon: 'map-outline', to: '/r/riders', area: 'live' },
  { role: 'p', label: 'Approvals', icon: 'checkmark-done-circle-outline', to: '/p/approvals', area: 'approvals' },
  { role: 'p', label: 'Find an order', icon: 'search', to: '/p/orders', area: 'orders' },
  { role: 'p', label: 'Find a restaurant', icon: 'storefront-outline', to: '/p/restaurants', area: 'restaurants' },
  { role: 'p', label: 'Live map', icon: 'map-outline', to: '/p/live', area: 'live' },
] as const;
/** What the floating button offers on a screen without actions of its own: never the screen that is open already. */
export const standardActions = (me: Who, path: string) => {
  const mine = new Set(areasFor(me).map((a) => a.id));
  return QUICK.filter((x) => x.role === (me.role === 'ADMIN' ? 'r' : 'p') && mine.has(x.area) && x.to !== path);
};
