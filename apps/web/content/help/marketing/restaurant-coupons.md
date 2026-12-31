---
title: Create coupon codes
summary: Make flat or percentage coupon codes with a minimum order, usage limits and an end date, and switch them on or off.
audience: RESTAURANT_ADMIN
appArea: admin.coupons
tags: coupons, promo code, discount, welcome50, usage limit
related: restaurant-offers, restaurant-coupon-campaigns, restaurant-happy-hours
language: en
---
## What it is

Coupons are codes customers type at checkout for a discount. Find them under **Storefront CMS > Promotions > Coupons**. The table shows each coupon's code, type, minimum order, limits, validity, usage and an **Active** switch.

## Quick start

If you have no coupons yet, tap **Create WELCOME50**. It creates a coupon worth ₹50 off with a ₹250 minimum order, which you can edit afterwards.

## Create a coupon

![The top of the New coupon form with the code and description](/tutorials/help-coupon-form.webp)

1. Tap **New coupon**.
2. Enter a **Code**. It is converted to capitals; only letters, numbers, hyphens and underscores are kept.
3. Pick the **Branch** and add a **Description** – this is what customers see.
4. Choose **Flat amount** (enter **Flat off (₹)**) or **Percentage** (enter **Percent off (%)** and a **Cap (max ₹ off)**).
5. Set **Min order (₹)**, **Per-user limit**, **Total usage limit**, **Valid from** and **Valid until**.
6. Tap **Create coupon**.

To edit, click the coupon's row. To stop a coupon, turn off its **Active** switch or open it and tap **Deactivate** – existing redemptions stay intact.

## What checkout checks

When a customer enters a coupon code, it is applied only if:

- the coupon is active,
- its **Valid from** date has arrived and its **Valid until** date has not passed,
- the order is from your restaurant – a coupon belongs to the restaurant of the branch it was created for, so it works at any of your branches but not at other restaurants on Flavrly,
- the total usage limit has not been reached,
- the customer has not already used it up to the per-user limit, and
- the cart subtotal meets the minimum order.

The discount is capped so it never exceeds the cart subtotal.

## Good to know

- Coupons marked **Expired** in the list are past their end date.
- A coupon with a future **Valid from** date is refused at checkout until that date – you can create it ahead of a promotion.
- **Auto-apply rule**: a coupon set to **First order only** or **After N orders** is added at checkout by itself for a signed-in customer it fits. If several fit, the one worth most is used. The customer sees the code and can remove it, and a code they type is used instead. **First order only** also limits a typed code to first orders. **On birthday** and **Custom** have no effect today. A coupon is never added on top of an offer.
- For automatic discounts, first-order deals, buy-one-get-one and scheduled promotions, use [Offers](help:restaurant-offers) instead – offers have their own eligibility rules and can apply without a code.
- To print codes on receipts or posters and track redemptions, use [Coupon campaigns](help:restaurant-coupon-campaigns).
