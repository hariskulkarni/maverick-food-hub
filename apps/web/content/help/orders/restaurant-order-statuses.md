---
title: Order statuses explained
summary: What every order status means, from Awaiting Payment and Order Received through Preparing, Ready and Delivered, plus cancellation and refund states.
audience: RESTAURANT_ADMIN, KITCHEN
appArea: admin.orders
tags: order status, lifecycle, received, accepted, preparing, ready, delivered, cancelled, refund
related: restaurant-cancel-orders-refunds, restaurant-accept-orders, kitchen-board, restaurant-dedicated-riders
language: en
---
## What it is

Every order moves through a fixed set of statuses. Flavrly only allows moves that make sense (for example, an order cannot jump from Order Received straight to Delivered), and each change is recorded on the order's **Status timeline**.

## Payment

- **Awaiting Payment** – an online-payment order is waiting for the payment to complete.
- **Payment Failed** – the payment provider rejected it.

Cash on delivery and wallet orders skip this step and arrive as Order Received.

## Restaurant steps

- **Order Received** – a new order waiting for you to accept it.
- **Accepted** – you have confirmed it.
- **Preparing** – the kitchen is cooking it.
- **Ready** (Ready for Pickup) – the food is packed. For delivery orders this is when riders are notified.

## Rider steps (delivery orders)

**Rider Assigned**, **Rider at Restaurant**, **Picked Up**, **Out for Delivery** and **Rider at Your Door**, then **Delivered**. The customer finds the delivery code on the order page.

## Delivery problems

- **Delivery Code Failed** – the code was entered wrongly too many times.
- **Customer Unreachable** – the rider could not contact the customer.
- **Delivery Failed** – the order could not be handed over.

## Cancellations and refunds

- **Cancelled by Customer**, **Cancelled by Restaurant**, **Cancelled by Support**, and the older plain **Cancelled**. On the Orders board, **Reject** on a new order cancels it. If the customer paid online, the full refund normally starts by itself. See [Cancel an order](help:restaurant-cancel-orders-refunds). The board's **Cancelled** filter shows all of these.
- **Refund Under Review**, **Refund Initiated** and **Refunded** track money going back to the customer.

## Good to know

- Pickup and dine-in orders never need a rider; they go from Ready to Delivered when you tap **Mark collected** (pickup) or **Mark served — complete** (dine-in) on the Orders board or the kitchen board.
- Customers follow the status on their order page. Text messages about orders are sent only when Flavrly has switched them on.
- When an order is Delivered, the customer earns loyalty points and is asked for feedback.
