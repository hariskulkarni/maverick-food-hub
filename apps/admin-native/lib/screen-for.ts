/** Website path to screen. The first match wins; an area without a screen in the app goes to the home tab. */
const SCREENS: [RegExp, string][] = [
  [/^\/(?:admin\/orders|kitchen\/orders)\/([\w-]+)$/, '/r/orders/$1'],
  [/^\/(?:admin\/orders|kitchen)(?:\/|$)/, '/r/orders'],
  [/^\/admin\/menu(?:\/|$)/, '/r/menu'],
  [/^\/admin\/live(?:\/|$)/, '/r/riders'],
  [/^\/admin\/branches(?:\/|$)/, '/r/branches'],
  [/^\/admin\/riders(?:\/|$)/, '/r/riders/mine'],
  [/^\/admin\/safety(?:\/|$)/, '/r/riders/sos'],
  [/^\/admin(?:\/|$)/, '/r/home'],
  [/^\/platform\/orders\/([\w-]+)$/, '/p/orders/$1'],
  [/^\/platform\/orders(?:\/|$)/, '/p/orders'],
  [/^\/platform\/approvals(?:\/|$)/, '/p/approvals'],
  [/^\/platform\/live(?:-ops)?(?:\/|$)/, '/p/live'],
  [/^\/platform\/restaurants\/([\w-]+)$/, '/p/restaurants/$1'],
  [/^\/platform\/restaurants(?:\/|$)/, '/p/restaurants'],
  [/^\/platform\/(?:rider-sos|rider-incidents|safety-alerts)(?:\/|$)/, '/p/riders/sos'],
  [/^\/platform\/riders\/([\w-]+)$/, '/p/riders/$1'],
  [/^\/platform\/riders(?:\/|$)/, '/p/riders'],
  [/^\/platform(?:\/|$)/, '/p/home'],
  [/^\/alerts$/, '/alerts'],
];

/** The screen for a website path or link, or null when there is none or it belongs to the other kind of account. */
export function screenFor(link: string, me: { role: string }): string | null {
  // "flavrlyadmin://admin/orders/1" and "https://portal.flavrly.in/admin/orders/1" are both /admin/orders/1.
  const path = `/${link.replace(/^https?:\/\/[^/]*/i, '').replace(/^[a-z]+:\/\//i, '').replace(/[?#].*$/, '').replace(/^\/+|\/+$/g, '')}`;
  for (const [from, to] of SCREENS) {
    const m = from.exec(path);
    if (!m) continue;
    const screen = to.replace('$1', m[1] ?? '');
    return screen === '/alerts' || screen.startsWith(me.role !== 'ADMIN' ? '/p/' : '/r/') ? screen : null;
  }
  return null;
}
