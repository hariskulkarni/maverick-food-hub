---
title: How payments and settlements work
summary: Online payments, cash on delivery and wallet orders, where to connect Razorpay, where to see your payments, and where to read about your settlement.
audience: RESTAURANT_ADMIN
appArea: admin.payments
tags: payments, cod, online payment, razorpay, settlement, commission, payout
related: restaurant-settlement-charges, restaurant-razorpay-setup, restaurant-sales-reports, restaurant-order-statuses, restaurant-accept-orders
language: en
---
## Payment methods

Customers can pay in these ways:

- **Online** through Razorpay. The order starts as **Awaiting Payment** and reaches you as **Order Received** once the payment completes. If the provider rejects it, the order becomes **Payment Failed**.
- **Cash on delivery (COD)** and **wallet** orders arrive as **Order Received** straight away.

## Connecting a payment gateway

Connect Razorpay in **Payments > Razorpay setup**. See [Connect Razorpay](help:restaurant-razorpay-setup). Secrets are stored encrypted. If your restaurant is part of a group, a child restaurant can use the parent's gateway without connecting its own.

## Seeing your payments

![The Payments page with the Razorpay setup button, the tabs and the status filter](/tutorials/help-payments.webp)

- **Admin > Payments**, with your Razorpay payments, refunds, disputes and settlements.
- **Dashboard > Payment mix (today)**.
- The **COD** and **Online paid** filters on **Admin > Orders**.
- The **Payment mode** report in **Admin > Reports**, with count and total per method.

## Your settlement

The Flavrly team prepares your settlement for each period. It takes off the commission, a payment fee when Flavrly collected the money, and taxes. [What Flavrly deducts](help:restaurant-settlement-charges) explains each one with an example.

## Good to know

- Your commission and payment fee rates are set for your restaurant by the Flavrly team.
- Payout timing is not shown in the restaurant admin. Contact platform support for settlement questions.
- Refunds follow the statuses **Refund Under Review**, **Refund Initiated** and **Refunded**. See [Order statuses](help:restaurant-order-statuses).
