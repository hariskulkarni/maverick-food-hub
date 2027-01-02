/** Every area of the app, once: the side menu, the tabs and the standard quick actions come from here. Add an area when its screen exists. */
// Nothing is imported here: the tests of apps/web read this file without the packages of the app.
export type BadgeKey = 'orders' | 'approvals' | 'live' | 'riders' | 'menu' | 'more';
export type GroupId = 'daily' | 'menu' | 'offers' | 'guests' | 'riders' | 'restaurants' | 'money' | 'support' | 'settings' | 'content' | 'system' | 'app';
interface Entry {
  id: string; title: string; icon: string; to: string; group: GroupId;
  /** The capability that opens the page on the website (PLATFORM_PAGE_GATES). The server decides in any case. */
  needs?: string;
  /** Only for this role. */
  role?: string;
  /** Short name on the tab bar; without it the area is only in the side menu. */
  tab?: string;
  badge?: BadgeKey;
  /** Other words a person may search for. */
  words?: string;
}
export const GROUPS: Record<GroupId, string> = { daily: 'Every day', menu: 'Menu tools', offers: 'Offers', guests: 'Guests', riders: 'Riders', restaurants: 'Restaurants', money: 'Money and reports', support: 'Support', settings: 'Settings', content: 'Website and training', system: 'People and system', app: 'App' };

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
  { id: 'payments', title: 'Payments', icon: 'card-outline', to: '/r/money', group: 'money', words: 'razorpay refund dispute settlement' },
  { id: 'razorpay-setup', title: 'Razorpay setup', icon: 'key-outline', to: '/r/money/setup', group: 'money', words: 'keys webhook test mode' },
  { id: 'pg', title: 'Flavrly PG payments', icon: 'business-outline', to: '/r/money/pg', group: 'money', words: 'upi bank statement refund' },
  { id: 'reports', title: 'Reports', icon: 'bar-chart-outline', to: '/r/reports', group: 'money', words: 'sales best sellers' },
  { id: 'report-files', title: 'Download a report', icon: 'download-outline', to: '/r/reports/download', group: 'money', words: 'csv excel tax' },
  { id: 'activity', title: 'Activity', icon: 'time-outline', to: '/r/reports/activity', group: 'money', words: 'who changed' },
  { id: 'offers', title: 'Offers', icon: 'pricetag-outline', to: '/r/offers', group: 'offers', words: 'promotion discount deal' },
  { id: 'happy-hours', title: 'Happy hours', icon: 'time-outline', to: '/r/offers/happy-hours', group: 'offers', words: 'hours cheaper' },
  { id: 'freebies', title: 'Free gifts', icon: 'gift-outline', to: '/r/offers/freebies', group: 'offers', words: 'freebie free dish' },
  { id: 'combos', title: 'Combos', icon: 'layers-outline', to: '/r/offers/combos', group: 'offers', words: 'bundle together' },
  { id: 'pairs', title: 'Goes well with', icon: 'git-merge-outline', to: '/r/offers/pairs', group: 'offers', words: 'cross-sell suggestion' },
  { id: 'coupons', title: 'Coupons', icon: 'pricetag-outline', to: '/r/coupons', group: 'offers', words: 'code discount welcome' },
  { id: 'campaigns', title: 'Coupon campaigns', icon: 'ticket-outline', to: '/r/coupons/campaigns', group: 'offers', words: 'poster qr report dine-in' },
  { id: 'challenges', title: 'Challenges', icon: 'trophy-outline', to: '/r/challenges', group: 'offers', words: 'reward loyalty' },
  { id: 'reviews', title: 'Google reviews', icon: 'star-outline', to: '/r/guests/reviews', group: 'guests', words: 'rating reply kit recovery insights' },
  { id: 'feedback', title: 'Feedback', icon: 'chatbox-ellipses-outline', to: '/r/guests/feedback', group: 'guests', words: 'rating complaint' },
  { id: 'reservations', title: 'Reservations', icon: 'calendar-outline', to: '/r/guests/reservations', group: 'guests', words: 'booking table dine in deposit' },
  { id: 'tables', title: 'Tables', icon: 'grid-outline', to: '/r/guests/tables', group: 'guests', words: 'qr code seats print' },
  { id: 'messages', title: 'Messages', icon: 'chatbubbles-outline', to: '/r/guests/messages', group: 'riders', words: 'chat rider' },
  { id: 'help', title: 'Help', icon: 'help-buoy-outline', to: '/r/help', group: 'app', words: 'support contact article' },
  { id: 'training', title: 'Training', icon: 'school-outline', to: '/r/help/training', group: 'app', words: 'lesson quiz certificate team' },
  { id: 'report-bug', title: 'Report a problem', icon: 'bug-outline', to: '/r/help/report-bug', group: 'app', words: 'bug error' },
  { id: 'settings', title: 'Settings', icon: 'settings-outline', to: '/r/settings', group: 'settings', words: 'logo phone hours tax licence gst reviews' },
  { id: 'branch-settings', title: 'Branch settings', icon: 'business-outline', to: '/r/settings/branches', group: 'settings', words: 'address pin hours fssai charge add outlet' },
  { id: 'zones', title: 'Delivery zones', icon: 'map-outline', to: '/r/settings/zones', group: 'settings', words: 'area pincode radius charge' },
  { id: 'team', title: 'Team', icon: 'people-outline', to: '/r/team', group: 'settings', words: 'staff kitchen manager access login' },
  { id: 'setup', title: 'Setup guide', icon: 'rocket-outline', to: '/r/settings/setup', group: 'settings', words: 'onboarding go live' },
  { id: 'phone', title: 'Phone orders', icon: 'call-outline', to: '/r/phone', group: 'daily', words: 'call customer payment link' },
  { id: 'storefront', title: 'Storefront', icon: 'color-palette-outline', to: '/r/storefront', group: 'settings', words: 'design banner kitchen sound ticket kot messages services' },
  { id: 'printers', title: 'Printers', icon: 'print-outline', to: '/r/printers', group: 'settings', words: 'kot bill ticket' },
  { id: 'integrations', title: 'POS connection', icon: 'swap-horizontal-outline', to: '/r/integrations', group: 'settings', words: 'novaryq integration' },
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
  { id: 'reports', title: 'Reports', icon: 'bar-chart-outline', to: '/p/reports', group: 'money', needs: 'platform:admin', words: 'csv excel download' },
  { id: 'analytics', title: 'Deep analytics', icon: 'analytics-outline', to: '/p/reports/analytics', group: 'money', needs: 'platform:admin', words: 'gmv top restaurants' },
  { id: 'review-analytics', title: 'Review analytics', icon: 'star-half-outline', to: '/p/reports/reviews', group: 'money', needs: 'platform:admin', words: 'rating stars' },
  { id: 'qr', title: 'QR codes', icon: 'qr-code-outline', to: '/p/reports/qr', group: 'money', needs: 'platform:admin', words: 'scan print' },
  { id: 'challenges', title: 'Challenges', icon: 'trophy-outline', to: '/p/rewards/challenges', group: 'offers', needs: 'platform:admin', words: 'reward loyalty' },
  { id: 'signup-bonus', title: 'Signup bonus', icon: 'gift-outline', to: '/p/rewards/signup-bonus', group: 'offers', needs: 'finance:read', words: 'new customer credit' },
  { id: 'support', title: 'Support', icon: 'help-buoy-outline', to: '/p/support', group: 'support', needs: 'ops:read', words: 'ticket help customer' },
  { id: 'feedback', title: 'Feedback', icon: 'chatbox-ellipses-outline', to: '/p/support/feedback', group: 'support', needs: 'ops:read', words: 'rating' },
  { id: 'messages', title: 'Messages', icon: 'chatbubbles-outline', to: '/p/support/messages', group: 'support', needs: 'ops:read', words: 'chat rider' },
  { id: 'rider-support', title: 'Rider support', icon: 'bicycle-outline', to: '/p/support/rider-support', group: 'support', needs: 'riders:read', words: 'ticket delete account' },
  { id: 'bugs', title: 'Bug reports', icon: 'bug-outline', to: '/p/support/bugs', group: 'support', needs: 'platform:admin', words: 'error access key' },
  { id: 'report-bug', title: 'Report a problem', icon: 'megaphone-outline', to: '/p/support/report-bug', group: 'app', words: 'bug' },
  { id: 'phone', title: 'Phone orders', icon: 'call-outline', to: '/p/phone', group: 'daily', needs: 'ops:write', role: 'ADMIN_ASSIST', words: 'call customer payment link' },
  { id: 'printers', title: 'Printers', icon: 'print-outline', to: '/p/printers', group: 'system', needs: 'ops:write', role: 'ADMIN_ASSIST', words: 'kot bill ticket' },
  { id: 'kyc', title: 'Rider documents', icon: 'id-card-outline', to: '/p/fleet/kyc', group: 'riders', needs: 'platform:admin', words: 'kyc approve aadhaar licence' },
  { id: 'phones', title: 'Phones of riders', icon: 'phone-portrait-outline', to: '/p/fleet/phones', group: 'riders', needs: 'riders:read', words: 'device battery signal gps' },
  { id: 'shifts', title: 'Rider shifts', icon: 'calendar-outline', to: '/p/fleet/shifts', group: 'riders', needs: 'riders:read', words: 'missed booked' },
  { id: 'incidents', title: 'Reports from riders', icon: 'warning-outline', to: '/p/fleet/incidents', group: 'riders', needs: 'riders:read', words: 'incident accident' },
  { id: 'integrity', title: 'False positions', icon: 'locate-outline', to: '/p/fleet/integrity', group: 'riders', needs: 'riders:read', words: 'integrity fake gps' },
  { id: 'surge', title: 'Busy areas', icon: 'flame-outline', to: '/p/fleet/surge', group: 'riders', needs: 'ops:read', words: 'surge zone pay' },
  { id: 'bonus', title: 'Rider bonus targets', icon: 'trophy-outline', to: '/p/fleet/incentives', group: 'riders', needs: 'finance:read', words: 'incentive' },
  { id: 'tiers', title: 'Rider tiers', icon: 'ribbon-outline', to: '/p/fleet/tiers', group: 'riders', needs: 'riders:read', words: 'gold silver platinum' },
  { id: 'referrals', title: 'Rider referrals', icon: 'gift-outline', to: '/p/fleet/referrals', group: 'riders', needs: 'riders:read', words: 'bonus invite' },
  { id: 'insights', title: 'How dispatch works', icon: 'analytics-outline', to: '/p/fleet/dispatch', group: 'riders', needs: 'platform:admin', words: 'insights waiting time' },
  { id: 'safety', title: 'Safety alerts', icon: 'shield-outline', to: '/p/fleet/safety', group: 'riders', needs: 'platform:admin', words: 'late signal' },
  { id: 'rider-rules', title: 'Rules for riders', icon: 'options-outline', to: '/p/fleet/settings', group: 'riders', needs: 'platform:admin', words: 'rider settings rain cash limit documents' },
  { id: 'money', title: 'Money', icon: 'wallet-outline', to: '/p/money', group: 'money', needs: 'finance:read', words: 'overview finance' },
  { id: 'withdrawals', title: 'Rider withdrawals', icon: 'cash-outline', to: '/p/money/rider-payouts', group: 'money', needs: 'finance:read', words: 'payout utr failed trip pay rider' },
  { id: 'cod', title: 'Cash on delivery', icon: 'cash-outline', to: '/p/money/cod', group: 'money', needs: 'finance:read', words: 'cod reconcile mismatch waive' },
  { id: 'settlements', title: 'Settlements', icon: 'document-text-outline', to: '/p/money/settlements', group: 'money', needs: 'platform:admin', words: 'statement tax tcs tds commission' },
  { id: 'pay-rules', title: 'Rider pay rules', icon: 'calculator-outline', to: '/p/money/rules', group: 'money', needs: 'finance:read', words: 'payout base km bonus' },
  { id: 'gateways', title: 'Payment gateways', icon: 'card-outline', to: '/p/money/gateways', group: 'money', needs: 'platform:admin', words: 'razorpay keys live test mode' },
  { id: 'razorpay', title: 'Razorpay', icon: 'list-outline', to: '/p/money/razorpay', group: 'money', needs: 'platform:admin', words: 'payments refunds disputes' },
  { id: 'flavrly-pg', title: 'Flavrly PG', icon: 'qr-code-outline', to: '/p/money/youpi', group: 'money', needs: 'platform:admin', words: 'youpi upi connection requests' },
  { id: 'pg-accounts', title: 'Receiving accounts', icon: 'business-outline', to: '/p/money/youpi/accounts', group: 'money', needs: 'platform:admin', words: 'bank verify upi' },
  { id: 'pg-ops', title: 'Flavrly PG operations', icon: 'construct-outline', to: '/p/money/youpi/ops', group: 'money', needs: 'platform:admin', words: 'exceptions approve bank entry allocation' },
  { id: 'people', title: 'People', icon: 'person-outline', to: '/p/people', group: 'system', needs: 'platform:admin', words: 'users customer suspend password wallet' },
  { id: 'team', title: 'Platform team', icon: 'key-outline', to: '/p/people/team', group: 'system', needs: 'iam:manage', words: 'iam role access super admin' },
  { id: 'test-accounts', title: 'Test accounts', icon: 'flask-outline', to: '/p/people/test-accounts', group: 'system', needs: 'platform:admin' },
  { id: 'watch', title: 'What is wrong now', icon: 'pulse-outline', to: '/p/system/observability', group: 'system', needs: 'platform:admin', words: 'observability alerts errors jobs server' },
  { id: 'health', title: 'System health', icon: 'heart-outline', to: '/p/system/health', group: 'system', needs: 'platform:admin', words: 'backup disk clean' },
  { id: 'security', title: 'Platform security', icon: 'lock-closed-outline', to: '/p/system/security', group: 'system', needs: 'platform:admin', words: 'two-step 2fa authenticator allowlist otp' },
  { id: 'audit', title: 'Audit log', icon: 'list-outline', to: '/p/system/audit', group: 'system', needs: 'platform:admin', words: 'who changed history' },
  { id: 'releases', title: 'App releases', icon: 'rocket-outline', to: '/p/system/releases', group: 'system', needs: 'platform:admin', words: 'apk upload version update' },
  { id: 'novaryq', title: 'Novaryq POS', icon: 'link-outline', to: '/p/system/novaryq', group: 'system', needs: 'platform:admin' },
  { id: 'setup', title: 'Set up restaurants', icon: 'construct-outline', to: '/p/setup', group: 'restaurants', needs: 'restaurants:read', words: 'commission group fssai licence staff order delete' },
  { id: 'new-restaurant', title: 'New restaurant', icon: 'add-circle-outline', to: '/p/setup/new', group: 'restaurants', needs: 'restaurants:write', words: 'add create' },
  { id: 'brands', title: 'Brands', icon: 'pricetags-outline', to: '/p/setup/brands', group: 'restaurants', needs: 'platform:admin', words: 'chain' },
  { id: 'discovery', title: 'Restaurants page', icon: 'images-outline', to: '/p/content/discovery', group: 'content', needs: 'cms:read', words: 'banner offer tile home discovery' },
  { id: 'training', title: 'Training', icon: 'school-outline', to: '/p/content/training', group: 'content', needs: 'cms:read', words: 'module lesson quiz certificate' },
  { id: 'training-progress', title: 'Who has finished', icon: 'ribbon-outline', to: '/p/content/training/dashboard', group: 'content', needs: 'riders:read', words: 'training learner late' },
  { id: 'help', title: 'Help articles', icon: 'help-buoy-outline', to: '/p/content/help', group: 'content', needs: 'platform:admin', words: 'article editor support' },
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
  return all.filter((a) => (!a.needs || me.can.includes(a.needs)) && (!a.role || a.role === me.role));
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
