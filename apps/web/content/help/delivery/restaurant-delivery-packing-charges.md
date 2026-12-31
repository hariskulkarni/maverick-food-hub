---
title: Set delivery, packing and tax charges
summary: How the delivery fee, packaging fee and tax on an order are worked out, where you set them, and which rule wins when you use delivery zones.
audience: RESTAURANT_ADMIN
appArea: admin.settings
tags: delivery fee, packaging fee, packing charge, tax, per km, free delivery, minimum order
related: restaurant-delivery-zones, restaurant-branch-settings, restaurant-settlement-charges
language: en
---
## Where you set charges

1. Open **Settings** and choose the **Branches** tab.
2. Open the branch.
3. Set **Delivery radius (km)**, **Tax rate (%)**, **Base delivery fee (₹)**, **Per-km delivery fee (₹)** and **Packaging fee (₹)**.
4. Tap **Save branch**.

![The charges of a branch: radius, tax, base fee, per-km fee and packaging fee](/tutorials/help-branch-fees.webp)

Every branch has its own charges.

## Delivery fee without zones

The fee is the base fee plus the per-km fee for every kilometre after the first one. The distance is measured in a straight line from your branch pin.

Example: base fee ₹40, per-km fee ₹8, customer 3 km away. The fee is ₹40 + 2 × ₹8 = ₹56.

Addresses farther away than the delivery radius cannot order.

## Delivery fee with zones

When a branch has at least one active [delivery zone](help:restaurant-delivery-zones), the zone rules replace the base fee, the per-km fee and the radius. In a zone you can:

- charge by order amount, for example ₹30 below ₹499 and free from ₹499,
- add a charge by distance,
- set a minimum order.

## Packaging fee

- It is one amount per order, not per dish.
- It is added to delivery and pickup orders.
- Dine-in orders have no packaging fee.

## Tax

Your tax rate is charged on the dishes after discounts. It is not charged on the delivery fee or the packaging fee. Ask your accountant which rate to use.

## The largest amounts you can enter

- Delivery radius: 100 km.
- Tax rate: 50%.
- Base delivery fee: ₹5,000.
- Per-km delivery fee: ₹500.
- Packaging fee: ₹1,000.

## Good to know

- New charges count for new orders only.
- Pickup and dine-in orders have no delivery fee.
- To see how these charges count when Flavrly settles with you, read [What Flavrly deducts](help:restaurant-settlement-charges).
