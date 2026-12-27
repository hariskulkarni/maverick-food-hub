# Razorpay go-live

Do the steps in order. Never paste keys into chat, email, tickets or commits; enter them only in the Flavrly screens or the server's `.env`.

## 1. Before merging: check production

On the VPS (`ssh deploy@<vps>`):

```bash
cd /opt/restaurant-manager/apps/web
DB=$(grep -E '^DATABASE_URL=' .env | tail -1 | cut -d= -f2- | tr -d "\"'"); DB=${DB%%\?*}
grep -E '^(DEMO_MODE|NODE_ENV)=' .env
psql "$DB" <<'SQL'
\echo '1. Duplicate captures: must be 0 rows, otherwise the migration fails'
SELECT "orderId", count(*) FROM "Payment"
WHERE "providerName" = 'razorpay' AND "status" = 'CAPTURED' GROUP BY 1 HAVING count(*) > 1;
\echo '2. Restaurants with Razorpay already saved: each must switch to its new webhook URL'
SELECT r.name, c.status FROM "IntegrationCredential" c JOIN "Restaurant" r ON r.id = c."restaurantId"
WHERE c.provider = 'RAZORPAY';
\echo '3. Online table deposits in flight: settle these by hand first, they can no longer be confirmed'
SELECT code, status, "depositAmount" FROM "Reservation"
WHERE "depositProviderOrderId" IS NOT NULL AND NOT "depositPaid" AND status = 'PENDING';
\echo '4. Old unprocessed Razorpay events: these will be replayed'
SELECT "eventType", count(*), min("createdAt") FROM "PaymentWebhookEvent"
WHERE provider = 'razorpay' AND NOT processed GROUP BY 1;
\echo '5. Captured gateway payments with no recorded account: held out of payouts until checked'
SELECT "providerName", count(*), sum(amount) FROM "Payment"
WHERE "providerName" IN ('razorpay', 'phonepe') AND status = 'CAPTURED' GROUP BY 1;
SQL
```

`DEMO_MODE` must be absent or `false`. It allows test keys and the mock gateway.

## 2. Deploy

1. Back up, from the laptop: `bash scripts/go-live.sh backup`.
2. Merge the PR. The automatic deploy then stops with "schema differs". That is expected; the old version keeps serving.
3. GitHub, Actions, **Deploy to VPS**, Run workflow, tick **migrate**.
4. GitHub, Actions, **Server ops**, `install-cron`. Without it nothing recovers lost webhooks.
5. Help articles, only if nobody edited them in the console, because this overwrites them: on the VPS, `npm run db:seed:help -- --update`.
6. Super admin, System health: the `razorpay` job must show a recent run.

Nothing takes money through Razorpay until a restaurant's keys and webhook secret are saved.

## 3. Test Mode proof (staging or `DEMO_MODE`, never the live site)

Production refuses `rzp_test_` keys by design. With test keys on a non-production copy that Razorpay can reach over HTTPS, prove what the fake gateway cannot:

- [ ] Card and netbanking payment: success, failure, closed window.
- [ ] A real webhook arrives and is processed ("last webhook received" in setup).
- [ ] Full and partial refund; refund repeated with the same key.
- [ ] A door payment link: paid, expired, cancelled.
- [ ] Offers and customer-paid fees: does the charged amount change? Keep both off in the Razorpay Dashboard unless this passes.
- [ ] Checkout opens inside the Instagram app and returns signed in.

## 4. Each Razorpay account

1. Account activated in the legal entity's name, with flavrly.in accepted as a website by Razorpay.
2. Dashboard, Webhooks: paste the URL and tick the events shown in Flavrly's setup screen, create a secret, paste it into Flavrly.
3. Leave offers, customer-paid fees and instant refunds off.
4. One small real UPI payment, then a refund. Follow the settlement to the bank UTR on the Settlements screen.

Switch a restaurant between PhonePe and Razorpay only while it is closed.

## 5. Stop or roll back

- Stop new Razorpay payments: `RAZORPAY_NEW_PAYMENTS_DISABLED="true"` in `apps/web/.env`, then `pm2 restart <name> --update-env`. Get the name from `pm2 ls` first: the repo's own files disagree (`rm-web` in `scripts/go-live.sh`, `flavrly-prod` in `ecosystem.config.js`). Webhooks, recovery and refunds keep running.
- Code rollback: `bash scripts/go-live.sh rollback <previous sha>`. The migration only adds columns, tables and indexes, so the old code runs on it. Do not roll back while Razorpay payments or refunds are open: the old code lacks the recovery job and the per-account webhook URL.

## 6. Owner inputs still missing

Legal entity name, registered address, support phone, grievance officer; refund timing you commit to; commission statement; approval of the refund and privacy wording; Razorpay's answer on restaurants using their own accounts on flavrly.in; legal or CA advice on collecting for restaurants and on wallet refunds.
