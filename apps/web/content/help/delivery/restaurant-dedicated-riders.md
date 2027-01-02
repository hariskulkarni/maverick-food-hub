---
title: Manage dedicated riders and dispatch mode
summary: Choose whether ready orders go to the platform rider fleet, only your own riders, or your riders first, and add or remove dedicated riders.
audience: RESTAURANT_ADMIN
appArea: admin.riders
tags: riders, dedicated riders, dispatch, fleet, rider pool, fallback
related: restaurant-live-tracking, restaurant-rider-messages, restaurant-rider-safety, restaurant-order-statuses, restaurant-delivery-zones
language: en
---
## What it is

When a delivery order is marked **Ready**, a rider has to claim it. **Admin > Dedicated Riders** controls who can claim your orders and lets you keep your own roster of riders.

## Choose a dispatch mode

Under **Dispatch mode**, pick one:

![The three dispatch modes, the fallback window and the save button](/tutorials/help-dispatch-mode.webp)

- **Fleet only** – ready orders go straight to the platform-wide rider pool. Any online rider can claim them. This is the default. Your dedicated riders get none of your orders in this mode.
- **Dedicated only** – only riders dedicated to your restaurant can claim your orders. Orders wait until one of your riders is free.
- **Dedicated first, then fleet** – your riders get first chance. If none claims the order within the **Fleet fallback window (minutes)**, it opens to the platform fleet.

The fallback window must be between 1 and 120 minutes (default 5). Tap **Save dispatch mode** to apply.

## Add a dedicated rider

1. Tap **Add rider** (or **Add dedicated rider** when your roster is empty).
2. Enter the **Rider phone number** of an approved Flavrly rider.
3. Tap **Ask rider**. You see the same answer for every number: *If this number belongs to an approved Flavrly rider, they have been asked.* For privacy, we do not tell you whether the number belongs to a rider.
4. The rider gets a message, signs in at flavrly.in/rider and taps **Accept** or **No, thank you**. After a yes, the rider is on your roster with name and phone number.

The page shows the last 4 digits of the numbers you asked in the last 7 days. We do not show a no. After a no, you can ask the same rider again after 7 days. You can ask up to 20 times a day.

If the rider does not appear, ask them yourself. They may not be approved yet, ride for another restaurant, or hold cash that they must first hand in to Flavrly.

If your mode is **Fleet only**, the page shows a notice: choose another dispatch mode, or the rider gets no orders from you. The rider sees this too before answering.

## Your roster

The list shows each rider's name, phone, **Online** or **Offline** status, rating, deliveries and vehicle.

## Remove a rider

Use the remove action on the rider's row, then tap **Remove rider** in the confirmation. The rider returns to the platform-wide fleet and gets a message about it. To get them back later, ask them again by phone number.

If the rider still holds cash from your orders, the dialog shows the amount. Take the cash, tick **I have received this cash from the rider** and tap **Remove rider** again. The cash is then recorded as handed to you, and the rider gets a message with the amount. Tick it only when you have the money: it cannot be undone.

While the rider is delivering a cash order of yours, you cannot remove them. Wait until the delivery is finished.

## Good to know

- In a restaurant group, dedicated riders are shared across the group – any of them can take orders from any restaurant in the group.
- Pickup and dine-in orders never go to riders.
- See where riders are right now on [Live tracking](help:restaurant-live-tracking).
