---
title: Print a KOT (kitchen order ticket)
summary: Print a narrow kitchen ticket for any order from the Orders board, the order page or the kitchen board, and print customer invoices.
audience: KITCHEN, RESTAURANT_ADMIN
appArea: kitchen.board
tags: kot, print, kitchen ticket, printer, invoice, thermal
related: restaurant-printers, kitchen-board, kitchen-kot-settings, restaurant-accept-orders, restaurant-order-statuses
language: en
---
## What it is

A KOT (kitchen order ticket) is a short printout that tells the kitchen what to cook. Flavrly builds it as a simple page sized for narrow receipt paper and opens your browser's print dialog automatically.

## How to print a KOT

Tap **KOT** on any of these:

- an order card on the [kitchen board](help:kitchen-board),
- an order card on **Admin > Orders**,
- the order detail page (open an order from the Orders board).

The ticket opens in a new tab and the print dialog appears. Choose your kitchen printer and print.

## What's on the ticket

- The heading **KOT**, the restaurant and branch name, the order code, the date and time, the order type, and the table or scheduled time if there is one.
- One line per item with the quantity and item name, plus any notes the customer added to that item.
- The customer's order notes, if any.
- An "end of ticket" line.

A cancelled order's ticket says **CANCELLED** at the top.

## Change how the ticket looks

A restaurant admin can open **Admin > Storefront CMS > Kitchen & KOT** and choose the paper (58 mm, 80 mm or A4), text size, which details to show, how options look, whether identical dishes are added up, the order of dishes, one to three copies, and a line at the top and bottom. The preview shows the result, and **Test print** prints a sample. Dishes, quantities, options and notes on a dish always print.

## Print tickets automatically

![The kitchen board with Auto-print here set to Accepted orders](/tutorials/help-auto-print.webp)

On the [kitchen board](help:kitchen-board), set **Auto-print here** to **New orders** or **Accepted orders**. It is saved on that device only, so turn it on only on the one next to your printer. If a saved printer prints by itself, the board shows its name there instead.

## Printing an invoice

On **Admin > Orders** and on the order detail page, the **Invoice** (or **Invoice PDF**) button opens a PDF invoice for the order, which you can print or save.

## Good to know

- If an admin saved a printer in [Admin > Printers](help:restaurant-printers), the KOT button prints on it straight away. Otherwise printing goes through your browser, which asks before each print, also with auto-print, unless Chrome runs in kiosk printing mode.
- You can reprint a KOT any time – it is generated fresh from the order each time.
- The KOT lists the dishes inside each combo, and sizes, add-ons and free gifts.
