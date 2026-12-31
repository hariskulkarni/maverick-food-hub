/**
 * Razorpay admin screens in a real browser: keyboard focus, refreshes and line breaks, which static HTML cannot show.
 * The real components are bundled here and every request is answered below, so no server or database is needed:
 *   PLAYWRIGHT_NO_SERVER=1 npx playwright test e2e/razorpay-ops.spec.ts
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, test, type Page, type Route } from '@playwright/test';
import { build } from 'esbuild';

const WEB = path.resolve(__dirname, '..');
const BASE = 'http://localhost:3999';
const ENTRY = `
  import { createRoot } from 'react-dom/client';
  import { Toaster } from 'sonner';
  import { RazorpayConsole } from '@/components/razorpay/console';
  import { RazorpaySetup } from '@/components/razorpay/setup';
  import { RefundPanel } from '@/app/platform/orders/refund-panel';
  const q = new URLSearchParams(location.search);
  const scope = q.get('scope') ?? 'platform';
  const screen = { console: () => <RazorpayConsole scope={scope} restaurants={[]} />, setup: () => <RazorpaySetup restaurantId="r1" scope="admin" />,
    refund: () => <RefundPanel order={window.ORDER} onDone={() => {}} /> }[q.get('screen')];
  createRoot(document.getElementById('root')).render(<><main className="p-4 sm:p-6">{screen()}</main><Toaster /></>);
`;
let js = '';
let css = '';

test.beforeAll(async () => {
  const out = await build({
    stdin: { contents: ENTRY, resolveDir: WEB, loader: 'tsx' }, bundle: true, write: false, jsx: 'automatic', format: 'iife',
    alias: { '@': path.join(WEB, 'src') }, define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
  });
  js = out.outputFiles[0].text;
  css = execFileSync('npx', ['tailwindcss', '-i', 'src/styles/globals.css'], { cwd: WEB, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 });
});

type Api = (url: URL, method: string) => unknown;
// Verdana is wider than the app font, so a line that fits here fits there.
async function open(page: Page, query: string, api: Api, order?: object) {
  await page.route('**/*', async (route: Route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/app.js') return route.fulfill({ contentType: 'text/javascript', body: js });
    if (url.pathname === '/app.css') return route.fulfill({ contentType: 'text/css', body: css });
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: await api(url, route.request().method()) });
    return route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/app.css"><style>:root{--font-sans:Verdana,"DejaVu Sans"}</style><body><div id="root"></div><script>window.ORDER=${JSON.stringify(order ?? null)}</script><script src="/app.js"></script>`,
    });
  });
  page.on('dialog', (d) => d.accept());
  await page.goto(`${BASE}/?${query}`);
}

const CLEAR = { openDisputes: 0, nextDisputeDeadline: null, failedRefunds: 0, extraCaptures: 0, amountMismatches: 0, paidCashToo: 0, deadLetteredEvents: 0 };
const payment = (i: number, over: object = {}) => ({
  id: `p${i}`, orderId: `o${i}`, orderCode: `ORD-QA${String(i).padStart(4, '0')}`, restaurantName: 'Combo Nation of Pune', status: 'PENDING', extra: false, amountPaise: 1056400,
  feePaise: 1331, refundedPaise: 0, gatewayPaymentId: 'pay_9246f4b7cde7c6', settlementUtr: 'HDFCR52026122711', error: null, createdAt: '2026-12-27T18:06:00.000Z', ...over,
});
const refund = (id: string, over: object = {}) => ({
  id, orderId: 'o1', orderCode: 'ORD-QA0001', restaurantName: 'Combo Nation of Pune', status: 'FAILED', amountPaise: 1056400, gatewayRefundId: 'rfnd_9246f4b7cde7c6',
  arn: '10000000000000000000000', error: null, canRetry: true, createdAt: '2026-12-27T18:06:00.000Z', ...over,
});
const NOT_CONNECTED = {
  connection: 'DISCONNECTED', owner: null, inherited: false, activeGateway: null, mode: null, keyIdMasked: null, webhookUrl: 'https://flavrly.example/api/payments/rzp/webhook/r1',
  webhookSecretSet: false, webhookEvents: ['payment.captured'], lastWebhookAt: null, lastError: null, acceptingPayments: false,
  blockers: [{ code: 'NOT_CONNECTED', message: 'Razorpay is not connected.' }], openPayments: 0,
};
const CONNECTED = {
  ...NOT_CONNECTED, connection: 'CONNECTED', owner: { id: 'r1', name: 'Combo Nation' }, activeGateway: 'RAZORPAY', mode: 'test', keyIdMasked: 'rzp_test_••••0001',
  webhookSecretSet: true, acceptingPayments: true, blockers: [],
};
const slow = () => new Promise((r) => setTimeout(r, 300));
/** Text of the focused element, or BODY when focus was lost. */
const focused = (page: Page) => page.evaluate(() => (document.activeElement === document.body ? 'BODY' : (document.activeElement as HTMLElement).innerText));

test('recheck keeps focus and loaded rows, blocks a second press and reloads the cards', async ({ page }) => {
  let rechecks = 0;
  await open(page, 'screen=console', async (url, method) => {
    if (url.pathname.endsWith('/attention')) return { ...CLEAR, amountMismatches: rechecks ? 0 : 1 };
    if (method === 'POST') { await slow(); rechecks++; return { state: 'CAPTURED' }; }
    const from = Number(url.searchParams.get('cursor') ?? 0);
    const rows = Array.from({ length: 25 }, (_, i) => payment(from + i, rechecks && from + i === 27 ? { status: 'CAPTURED' } : {}));
    return { rows, nextCursor: from < 50 ? String(from + 25) : null };
  });
  await expect(page.getByText('Wrong amount taken', { exact: true }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Load more' }).press('Enter');
  await expect.poll(() => focused(page)).toContain('ORD-QA0025'); // the first new row

  const button = page.getByRole('row', { name: /ORD-QA0027/ }).getByRole('button', { name: 'Recheck' });
  await button.press('Enter');
  await expect(button).toHaveAttribute('aria-disabled', 'true');
  await button.press('Enter');
  await expect(page.getByText('Razorpay confirms this payment was made.')).toBeVisible();
  await expect(page.getByText('Nothing needs your attention')).toBeVisible();
  // The button is gone because the payment is settled, so its row holds the focus.
  await expect.poll(() => focused(page)).toContain('ORD-QA0027');
  await expect(page.locator('tbody > tr')).toHaveCount(50);
  expect(rechecks).toBe(1);

  await page.getByRole('button', { name: 'Load more' }).press('Enter');
  await expect.poll(() => focused(page)).toContain('ORD-QA0050');
  await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
});

test('sending a refund again shows the new attempt and reloads the cards', async ({ page }) => {
  let sent = false;
  let counts = 0;
  await open(page, 'screen=console', (url, method) => {
    if (url.pathname.endsWith('/attention')) { counts++; return { ...CLEAR, failedRefunds: 1 }; }
    if (method === 'POST') { sent = true; return { status: 'PENDING' }; }
    if (!url.pathname.endsWith('/refunds')) return { rows: [], nextCursor: null };
    const all = [...(sent ? [refund('new', { status: 'PENDING', canRetry: false })] : []), refund('old', { canRetry: !sent })];
    return { rows: url.searchParams.get('status') ? all.filter((r) => r.status === 'FAILED') : all, nextCursor: null };
  });
  await page.getByRole('button', { name: /Show them/ }).click();
  const status = page.getByLabel('Status');
  await expect(status).toHaveValue('OWED');
  await expect(status.locator('option:checked')).toHaveText('Failed and still owed');
  const before = counts;
  await page.getByRole('button', { name: 'Send again' }).press('Enter');
  await expect(page.locator('tbody').getByText('Sent, waiting for confirmation')).toBeVisible();
  await expect(status).toHaveValue('');
  expect(counts).toBeGreaterThan(before);
  await expect.poll(() => focused(page)).toContain('Sent, waiting for confirmation');
});

test('"Show them" asks for the rows its card counted', async ({ page }) => {
  const asked: string[] = [];
  await open(page, 'screen=console&scope=admin', (url) => {
    if (url.pathname.endsWith('/attention')) return { ...CLEAR, extraCaptures: 1, amountMismatches: 1 };
    asked.push(url.searchParams.get('status') ?? '');
    return { rows: [], nextCursor: null };
  });
  for (const [card, value, label] of [['Extra payments', 'EXTRA', 'Extra payments to send back'], ['Wrong amount taken', 'WRONG_AMOUNT', 'Wrong amount taken']]) {
    await page.getByRole('button', { name: new RegExp(`Show them.*${card}`) }).click();
    await expect(page.getByLabel('Status')).toHaveValue(value);
    await expect(page.getByLabel('Status').locator('option:checked')).toHaveText(label);
    await expect.poll(() => asked.at(-1)).toBe(value);
  }
});

test('key test: focus stays after a failure, one request per press, and passing is announced', async ({ page }) => {
  let tests = 0;
  await open(page, 'screen=setup', async (_, method) => {
    if (method !== 'POST') return NOT_CONNECTED;
    await slow();
    return ++tests === 1 ? { ok: false, error: 'Authentication failed' } : { ok: true };
  });
  await page.getByRole('button', { name: 'I have my keys' }).click();
  await page.getByLabel('Key ID').fill('rzp_test_BrowserQa0001');
  await page.getByLabel('Key Secret', { exact: true }).fill('nope');
  await page.getByRole('button', { name: 'Test these keys' }).press('Enter');
  await page.keyboard.press('Enter'); // still on the button, which is busy now
  await expect(page.getByText('Razorpay did not accept these keys')).toBeVisible();
  expect(await focused(page)).toBe('Test these keys');
  expect(tests).toBe(1);

  await page.keyboard.press('Enter');
  const spoken = page.locator('[aria-live]').getByText('Razorpay accepted your keys');
  await expect(spoken).toBeVisible();
  await expect(page.getByText('They are not saved yet')).toBeVisible();
  await expect(page.getByRole('button', { name: /Paste your keys and test them/ })).toContainText('Passed, not saved yet');
  await expect.poll(() => focused(page)).toContain('Tell Razorpay where to send updates');
});

test('Escape in the Disconnect dialog returns to its button', async ({ page }) => {
  await open(page, 'screen=setup', () => CONNECTED);
  await page.getByRole('button', { name: 'Disconnect Razorpay' }).press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await focused(page)).toBe('Disconnect Razorpay');
});

test('refund: nothing is chosen while the holder is unknown', async ({ page }) => {
  await open(page, 'screen=refund', () => ({}), {
    id: 'o1', status: 'CANCELLED', total: '500.50', paymentMethod: 'RAZORPAY', refunds: [],
    payments: [{ id: 'p', status: 'CAPTURED', providerName: 'razorpay', credentialOwnerId: null, gatewayPaymentId: 'pay_1' }],
  });
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Choose where to send the money' })).toBeDisabled();
  await page.getByLabel(/Original payment/).check();
  await expect(page.getByRole('button', { name: 'Refund ₹500.50 to original payment' })).toBeEnabled();
});

for (const width of [320, 390, 1280]) {
  // The app's side menu takes 240 px from the desktop screens.
  test(`codes, dates and badges stay on one line at ${width}px, with nothing cut off`, async ({ page }) => {
    await page.setViewportSize({ width: width === 1280 ? 1040 : width, height: 900 });
    const problems = (wrap = false) => page.evaluate((text) => {
      const out: string[] = [];
      if (document.documentElement.scrollWidth > document.documentElement.clientWidth) out.push('page scrolls sideways');
      for (const box of document.querySelectorAll('.overflow-x-auto')) if (box.scrollWidth > box.clientWidth) out.push(`table is ${box.scrollWidth - box.clientWidth}px too wide`);
      const walk = document.createTreeWalker(document.getElementById('root')!, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (!new RegExp(text).test(n.nodeValue ?? '')) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
        if (lines.size > 1) out.push(`${n.nodeValue} breaks over ${lines.size} lines`);
        const cell = n.parentElement!.closest('dd, td');
        if (cell && range.getBoundingClientRect().right > cell.getBoundingClientRect().right + 0.05) out.push(`${n.nodeValue} is cut off`);
      }
      return out;
    }, wrap ? 'Not yet' : '^ORD-|\\d{4}, \\d+:\\d\\d');

    for (const scope of ['platform', 'admin']) {
      await page.unrouteAll();
      await open(page, `screen=console&scope=${scope}`, (url) => {
        const at = '2026-12-27T18:06:00.000Z';
        if (url.pathname.endsWith('/attention')) return CLEAR;
        if (url.pathname.endsWith('/payments')) return { rows: [payment(1), payment(2, { status: 'CAPTURED', extra: true, refundedPaise: 5000 }), payment(3, { status: 'AUTHORIZED' })], nextCursor: null };
        if (url.pathname.endsWith('/refunds')) return { rows: [refund('a'), refund('b', { status: 'PENDING' })], nextCursor: null };
        if (url.pathname.endsWith('/disputes')) return { rows: [{ id: 'disp_9246f4b7cde7c6', orderId: 'o', orderCode: 'ORD-QA0001', restaurantName: 'Combo Nation of Pune', amountPaise: 1056400, phase: 'pre_arbitration', status: 'open', reasonCode: 'goods_not_received', respondBy: at }], nextCursor: null };
        return { rows: [{ id: 'setl_1', restaurantName: 'Combo Nation of Pune', amountPaise: 1056400, feesPaise: 1331, taxPaise: 203, status: 'processed', utr: 'HDFCR52026122711', createdAt: at }], nextCursor: null };
      });
      for (const tab of ['Payments', 'Refunds', 'Disputes', 'Settlements']) {
        await page.getByRole('tab', { name: tab }).click();
        await expect(page.getByText(/27 Dec 2026/).filter({ visible: true }).first()).toBeVisible();
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${scope}-${tab}-${width}.png`, fullPage: true });
        expect.soft(await problems(), `${scope} ${tab}`).toEqual([]);
      }
    }
    await page.unrouteAll();
    await open(page, 'screen=setup', () => CONNECTED);
    await page.getByRole('button', { name: /Check that you are ready/ }).click();
    await expect(page.getByText('Not yet').first()).toBeVisible();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ready-${width}.png`, fullPage: true });
    expect(await problems(true)).toEqual([]);
  });
}
