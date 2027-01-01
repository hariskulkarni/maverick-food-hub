---
title: Use Flavrly PG for UPI payments (experimental)
summary: What Flavrly PG is, how to ask for it, how to upload a bank statement so paid orders reach the kitchen, and how refunds work.
audience: RESTAURANT_ADMIN
appArea: admin.payments
tags: flavrly pg, upi, bank statement, utr, experimental, reconciliation
related: restaurant-razorpay-setup, restaurant-payments-overview, restaurant-settlement-charges
language: en
---
## What it is

Flavrly PG is an experiment. Customers pay by UPI straight into your bank account. An order reaches your kitchen only after the payment is found on your bank statement.

> Flavrly PG is not certified by a bank. Use it only for small amounts, and only if you accept the risk. You can take at most 20 payments a day, and one order can be at most ₹5,000. Flavrly can set lower limits for you. For normal online payments, [connect Razorpay](help:restaurant-razorpay-setup).

## Ask for it

![The Flavrly PG request page with the caution, the tick box and the request button](/tutorials/help-flavrly-pg.webp)

1. Open **Admin > Flavrly PG** and tap **Feature status & UPI ID requests**.
2. Read the caution and tick the box.
3. Tap **Request this feature**. The page then says **Pending super-admin approval.**
4. After approval, enter your UPI ID under **Request a new receiving UPI ID** and tap **Request change**.

The Flavrly team checks the bank account before a UPI ID is used.

## Match payments with your bank

1. Download a statement from your bank as a CSV file.
2. On the **Flavrly PG** page, go to **Upload bank statement (CSV)**.
3. Choose the **Receiving account** and the file.
4. Tap **Import statement**.

Do this often on a working day. A customer who has paid waits until the payment is found. **Paid, no bank credit > 30 min** shows how many are waiting.

## Paid orders waiting for your confirmation

If a payment is found late, the order is not sent to the kitchen by itself. Tap **Confirm…** if you can still cook it, or **Decline…** if you cannot. A declined order is cancelled and the customer must be refunded.

## Refunds

The money is in your bank account, so you send the refund from there.

1. Look under **Refunds to send**.
2. A second admin taps **Approve**. The person who asked for the refund cannot approve it.
3. Send the money from your bank.
4. Tap **Mark sent** and enter the bank's refund reference.

## Good to know

- **Unmatched bank credits** are payments that belong to no order yet. The Flavrly team checks them.
- **Export reconciliation** downloads one row per payment for the dates you choose, as CSV or Excel.
- Kitchen logins cannot open this page.
