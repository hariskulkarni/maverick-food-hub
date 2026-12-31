---
title: Use the kitchen board
summary: How kitchen staff see new orders, accept them, move them from Accepted to Preparing to Ready, and silence the new-order alarm.
audience: KITCHEN, RESTAURANT_ADMIN
appArea: kitchen.board
tags: kitchen, kds, board, new order, accept, preparing, ready, sound
related: kitchen-kot-settings, kot-printing, restaurant-order-statuses, restaurant-accept-orders, restaurant-staff-roles
language: en
---
## What it is

The kitchen board at [/kitchen](/kitchen) is a live screen for the cooking line. Kitchen and admin accounts can open it. It shows every open order in four columns:

- **New** – orders waiting to be accepted (Received).
- **Accepted** – confirmed, not yet started.
- **Preparing** – being cooked.
- **Ready** – packed and waiting for the rider, or for the customer to collect or be served.

Orders appear and move by themselves; you don't need to reload.

## How to work an order

![The kitchen board with a new order and the Accept order and Reject buttons](/tutorials/help-kitchen-new.webp)

1. In **New**, check **Food ready in**, change the minutes if you need to, and tap **Accept order**. If you cannot make it, tap **Reject** and confirm. After you accept, the kitchen cannot cancel the order. Tell your manager. See [Cancel an order](help:restaurant-cancel-orders-refunds).
2. In **Accepted**, tap **Start preparing**.
3. In **Preparing**, tap **Food ready**.
4. For self-pickup and dine-in orders, finish the order from **Ready**:
   - Pickup: tap **Mark collected** when the customer has collected it.
   - Dine-in: tap **Mark served — complete** once the food is at the table.

Delivery orders are completed by the rider at hand-over. If your own staff take the food to the customer, tap **Delivered by our staff**. This works only while no rider has the order.

Each card shows the items and quantities, the order code, the time since it started, and a pickup code for self-pickup orders. Combo items list what goes into the combo, so you know exactly what to plate. Tap **KOT** to print a kitchen ticket – see [KOT printing](help:kot-printing).

## Food ready time

The minutes in **Food ready in** are filled in from your dishes' preparation times and how long your kitchen usually takes. After you accept, the customer sees when the food should be ready, and the card shows **Ready by** with the same time.

If you need longer, tap **+5 min** or **+10 min**. The customer sees the new time at once. If the time passes, the customer reads that the food is taking a little longer than expected. For a scheduled order, you choose the minutes when you tap **Start preparing**.

## New order alarm

When an order arrives, a banner says "New order — needs attention" and an alarm repeats, normally every 3 seconds. It stops when you accept the order on this screen or tap **ACKNOWLEDGE**. Use the **Sound on / Sound off** button to mute it on this device.

If you see **Sound is off. Tap here to turn it on**, tap it. Browsers block sound until someone touches the page, so do this each time you open the board.

## Late orders

A card gets a red outline when a **New** order has waited more than 5 minutes since it was placed, or an **Accepted** or **Preparing** order is more than 25 minutes past acceptance. Your admin can choose other times, and add a yellow outline before the red one. The timer on each card shows the minutes elapsed.

## A dish runs out

Tap **Sold out** in the top bar and switch the dish off. Customers cannot order it until you switch it on again.

## Change the sounds and the look

A restaurant admin can open **Admin > Storefront CMS > Kitchen & KOT** to choose the sounds, volume and how often they repeat, add sounds for cancelled orders and arriving riders, and set the text size, dark colours, orders in a row, flashing new orders, the minutes for yellow and red, and keeping the screen awake. Open boards change within 15 seconds. See [Kitchen sounds, screen and ticket](help:kitchen-kot-settings).

## Good to know

- If the account covers several restaurants, filter tabs and coloured labels show which restaurant each order belongs to.
- The **Live** badge means real-time sync is working. If it shows "Synced Ns ago", tap **Refresh**.
- Admins can do the same steps from **Admin > Orders**; both screens stay in sync.
