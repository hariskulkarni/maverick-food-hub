---
title: Connect Razorpay to take online payments
summary: Six steps to connect your own Razorpay account: get keys, test them, add the webhook, save the secret, get your website approved and run the ready check.
audience: RESTAURANT_ADMIN
appArea: admin.payments
tags: razorpay, online payment, setup, api key, webhook, secret, test mode, live mode, gateway
related: restaurant-razorpay-refunds, restaurant-payments-overview, restaurant-go-live-checks
language: en
---
## Before you start

You need a Razorpay account in the name of the business that receives the money. Razorpay asks for your PAN, bank account and FSSAI certificate before it gives you live keys. You can practise in Test Mode while you wait.

If your restaurant belongs to a group, open **Payments > Razorpay setup** first. **Money goes to** shows whose account is in use. If it names your parent brand, online payments already work through that account. Connect your own only if you want the money to come to you directly.

## The six steps

1. **Get your keys.** In Razorpay open **Account & Settings > API Keys** and generate a key. The Key Secret is shown only once, so keep the page open until step 4 is done.
2. **Paste and test.** In Flavrly open **Payments > Razorpay setup**, paste the Key ID and Key Secret, and tap **Test these keys**. Nothing is saved yet, so stay on the page until step 4 is done. If you leave, you paste the keys again.
3. **Add the webhook.** A webhook is how Razorpay tells Flavrly that a payment or refund went through. In Razorpay open **Account & Settings > Webhooks > Add New Webhook**. Copy the URL and the secret from step 3 on our page, and tick every event in the list.
4. **Save and connect.** Check that step 4 has the same secret you used in Razorpay, then tap **Save and connect**. Online payments stay off until you do this.
5. **Website approval.** Razorpay must approve the website where customers pay. Give it the website address shown in step 5 and the links to the Terms, Privacy, Refund and Contact pages.
6. **Ready check.** Every line should say **OK**. If something blocks payments, the box at the top names it and the button beside it opens the right step.

## Test Mode and Live Mode

The setup page has two tabs. Each has its own keys and its own webhook, and one never replaces the other.

- **Test Mode** takes keys that start with **rzp_test_**. No real money moves and no order is created, so nothing reaches your kitchen, sales or payouts. You can use it at any time, even while customers pay with live keys.
- **Live Mode** takes keys that start with **rzp_live_** and real payments. The six steps above are for this tab.

To practise, open the **Test Mode** tab, save your test keys, add the test webhook, then make a test payment and refund it. The list at the top shows what already works. When every line says **OK**, continue to Live Mode.

Flavrly can also put the whole platform in test mode for a while. Every page then shows a **Test mode** notice, new orders have a code that starts with **TEST-** and are marked **Test**, and no real money is taken. Do not cook or hand over food for a test order. When the notice is gone, new orders are real.

## Good to know

- **Customers pay through** on the setup page should say Razorpay. If it names another service, contact Flavrly support.
- Never send your Key Secret or webhook secret by chat or email. Flavrly support does not need them.
- Before you disconnect Razorpay, check the number of open payments in the warning. It is safer to wait until it is zero.
- If you limit your Razorpay keys to certain IP addresses, ask Flavrly support for our server address first. Otherwise payments stop.
- For your first real order, place a small one yourself, pay it and refund it. See [Razorpay refunds and disputes](help:restaurant-razorpay-refunds).
