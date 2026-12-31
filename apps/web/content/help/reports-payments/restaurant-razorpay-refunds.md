---
title: Razorpay refunds, disputes and settlements
summary: What each refund status means, where the money comes from, how to answer a dispute before its deadline, and how to match Razorpay settlements to your bank statement.
audience: RESTAURANT_ADMIN
appArea: admin.payments
tags: razorpay, refund, dispute, chargeback, settlement, utr, arn, extra payment
related: restaurant-razorpay-setup, restaurant-payments-overview, restaurant-order-statuses
language: en
---
## Where to look

Open **Payments** in the restaurant admin. **Needs attention** at the top lists anything that needs a person. Below it are your payments, refunds, disputes and settlements.

## Refund statuses

- **Sent, waiting for confirmation** - Razorpay has the request, but it is not final. Do not send the money again.
- **Refunded** - Razorpay has confirmed the refund. The bank can still take 5 to 7 working days, sometimes longer, to show it. If the customer cannot see it, give them the **Bank ref.** (the ARN) when one is shown. Their bank can trace it.
- **Failed** - the customer has not received the money. Contact Flavrly support.

When you reject or cancel a paid order, also from your Novaryq till, the full refund to the customer normally starts by itself. See [Cancel an order and refunds](help:restaurant-cancel-orders-refunds). The Flavrly team sends all other refunds. You can follow them here but not start them from this page.

## Where the refund money comes from

If the payment went to your own Razorpay account, a refund to the original payment comes out of your Razorpay balance. Keep enough balance there, or the refund can fail.

A refund to the customer's Flavrly wallet is different. Flavrly gives the credit, and then needs to recover that amount from you if you collected the payment.

## Extra payments

Sometimes a customer pays twice, or pays just after an order is cancelled. The payment is marked **Extra payment**. Flavrly sends it back in full automatically. If it still says **must go back to the customer** the next day, contact support.

## Disputes

A dispute means a customer has asked their bank to take a payment back.

1. Open the **Disputes** tab and note **Answer by**.
2. Sign in to the Razorpay Dashboard with the account that received the money and open **Disputes**.
3. Send your proof, such as the bill and delivery details, before the deadline. If you miss it, the money usually goes back to the customer.

You answer in Razorpay, not in Flavrly.

## Settlements

Razorpay sends your money to the bank in batches. Match the **Bank ref.** (the UTR) with your bank statement. **Sent to bank** means the transfer has started; the credit can take a few hours. A **Failed** settlement usually needs you to check the bank account in Razorpay.
