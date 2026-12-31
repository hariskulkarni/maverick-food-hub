---
title: What Flavrly deducts and how your settlement works
summary: See how commission, payment fee and taxes are worked out on a delivered order, with an example, and when you owe Flavrly instead of the other way round.
audience: RESTAURANT_ADMIN
appArea: admin.payments
tags: settlement, commission, payout, payment fee, gst, tds, tcs, deduction, statement
related: restaurant-payments-overview, restaurant-razorpay-refunds, restaurant-sales-reports, restaurant-delivery-packing-charges
language: en
---
## What it is

A settlement adds up your delivered orders for a period and takes off what Flavrly charges. The result is what Flavrly pays you, or what you owe Flavrly. The Flavrly team prepares it. The statement is not shown in the restaurant admin, so ask support for a copy.

## What is deducted

- **Commission**: a percentage of the dishes, after the discounts you pay for. It is not charged on tax, packaging or delivery. The standard rate is 15%.
- **Payment fee**: only when the customer paid online into Flavrly's account. The standard rate is 2%. If the real fee is known, that fee is used.
- **GST on fees**: 18% of the commission and the payment fee.
- **TDS**: normally 0.1% of dishes, packaging and delivery before discounts.
- **TCS**: normally 0%.

Your own commission and payment fee can be different. You see them in the **Payments** step of the [setup guide](help:restaurant-setup-guide). The tax rates are set by Flavrly. Ask your accountant how they affect you.

## An example

An order has dishes for ₹800, packaging ₹20, delivery ₹40 and tax ₹35. The customer used your own ₹100 coupon and paid ₹795 online into Flavrly's account.

- Commission: 15% of ₹700 is ₹105.
- Payment fee: 2% of ₹795 is ₹15.90.
- GST on fees: 18% of ₹120.90 is ₹21.76.
- TDS: 0.1% of ₹860 is ₹0.86.
- Total deducted: ₹143.52.
- Flavrly pays you ₹795 − ₹143.52 = **₹651.48**.

If the customer paid into your own Razorpay account, you already have the ₹795. There is no payment fee to Flavrly, and you owe Flavrly ₹124.76.

## Who holds the money

- **Online, your own Razorpay account**: you have the money. You owe Flavrly its charges.
- **Online, Flavrly's account**: Flavrly pays you what is left.
- **Cash taken at your counter, by your staff or by your dedicated rider**: you have the money. You owe Flavrly its charges.
- **Cash taken by a Flavrly rider**: the payout for that order waits until Flavrly has checked the cash.

## Discounts, refunds and cancelled orders

- You pay for your own coupons and offers. They also lower the commission.
- Flavrly pays for its own discounts. That amount is added back to your settlement.
- A refund for part of an order lowers both your sales and the charges by the same share.
- Cancelled and failed orders have no value and no charges.

## Good to know

- An order counts on the day it was delivered.
- Payout dates are not shown in the restaurant admin. Ask Flavrly support.
- Money that Razorpay sends to your bank is a different thing. See [Razorpay refunds, disputes and settlements](help:restaurant-razorpay-refunds).
