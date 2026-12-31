---
title: Cancel an order and what happens to the refund
summary: When you can reject or cancel an order, how the customer's money goes back, and what happens when an order is not accepted in time.
audience: RESTAURANT_ADMIN
appArea: admin.orders
tags: cancel order, reject, refund, auto cancel, not accepted, cash on delivery
related: restaurant-accept-orders, restaurant-order-statuses, restaurant-razorpay-refunds, restaurant-pause-orders
language: en
---
## When you can cancel

- **Order Received**: tap **Reject** on **Admin > Orders** or on the kitchen screen.
- **Accepted** or **Preparing**: there is no cancel button. Contact Flavrly support from the [help center](help:restaurant-help-center).
- **Ready**, with no rider on the order: an admin can tap **Cancel order** on **Admin > Orders** and confirm.
- After a rider has taken the order: you cannot cancel it. Contact Flavrly support.

![An order that is ready, with the Cancel order button](/tutorials/help-orders-ready.webp)

> **Reject** on **Admin > Orders** works at once and does not ask again. The kitchen screen asks you to confirm. You cannot bring a cancelled order back.

## What happens to the money

- **Cash on delivery**: nothing was paid, so there is nothing to refund.
- **Paid online through Razorpay**: the full refund starts by itself. It goes back to where the payment came from. Wallet money and points used on the order go back too.
- **If the refund cannot start**: the order waits for the Flavrly team, who send the refund.

The message on the screen tells you which one happened:

- "The customer's refund has started."
- "Flavrly will review the customer's refund. No money has been sent back yet."

You do not need to send money yourself in either case. Follow Razorpay refunds in **Payments > Refunds**. See [Razorpay refunds](help:restaurant-razorpay-refunds).

## Orders you do not accept in time

An order that nobody accepts is cancelled by itself, normally after 15 minutes. If the customer paid, the refund starts in the same way. If the order comes in while your branch is closed, the time starts when you open. For a scheduled order, the time starts shortly before it is due.

To avoid this:

1. Keep the Orders page or the kitchen screen open, with the sound on.
2. [Pause orders](help:restaurant-pause-orders) when you are too busy.
3. Turn on **Auto-accept orders** if you always accept. See [Order flow settings](help:restaurant-order-flow-settings).

## Refund for part of an order

You cannot send a part refund from the restaurant admin. If a dish was missing or wrong, contact Flavrly support with the order ID.

## Good to know

- A free gift goes back into stock when the order is cancelled.
- The **Cancelled** filter on the Orders page shows every kind of cancellation.
- The **Cancelled orders** report lists the reason and the refunded amount. See [Reports](help:restaurant-sales-reports).
