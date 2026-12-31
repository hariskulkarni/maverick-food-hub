---
title: Add sizes, variants and add-ons to an item
summary: Offer Half/Full or Small/Large sizes with their own prices, and add-on groups like Extra cheese with minimum and maximum choices.
audience: RESTAURANT_ADMIN
appArea: admin.menu
tags: variants, sizes, add-ons, modifiers, half, full, extra cheese
related: menu-items-manage, menu-item-availability, menu-bulk-import-export
language: en
---
## What it is

**Variants** are sizes or versions of one dish, such as Half and Full. **Add-on groups** are optional or required extras, such as "Add-ons" with an "Extra cheese" option.

## Where to find it

Save the item first. Then open it with the pencil (**Edit**) and expand **Variants & add-ons** at the bottom of the dialog. The header shows a short summary, or "None yet".

## Add sizes / variants

![Two sizes of a dish, each with its own price](/tutorials/help-menu-sizes.webp)

1. Under **Sizes / variants**, enter a **Name** (for example "Full") and a **Price (₹)**, then add it.
2. Repeat for each size. **Suggest sizes** proposes common sizes based on the item name, when it recognises one.
3. On each variant, use **Default** to choose the size picked when the customer does not choose, and **Available** to switch a size off.

A variant's price **replaces** the item's base price – it is the full price for that size, not an extra charge. With no variants, the item uses its base price.

## Add add-on groups

1. Under **Add-on groups**, enter a **New group name** (for example "Add-ons") and add it.
2. Set **Min** and **Max** to control how many options a customer must or may choose, and turn on **Required** if a choice is mandatory.
3. Add options with an **Option** name and a **+ Price (₹)**. Use 0 for free options.
4. Use each option's **Available** switch to hide it temporarily.

An option's price is **added** to the selected size (or base) price.

## Give many dishes the same add-ons

1. In **Storefront CMS > Menu**, choose **Add-ons for many dishes** in the **Menu tools** box. You can also view one category, or tick dishes in the list, and choose **Add-ons** there.
2. Under **Start from**, choose **A new group**, or a group you already use.
3. Enter the **Group name**, set **Must choose**, **Choose at least** and **Choose at most**, and add each add-on with its extra price. You can paste two columns from a spreadsheet: name and price.
4. Under **Which dishes?**, tick a category for all its dishes, or open it and tick dishes one by one. **Show** can limit the list to veg or non-veg dishes.
5. If some dishes already have a group of this name, choose whether to update it, make it exactly the same, or leave it.
6. Choose **See what will change**, check the list, and save.

To take a group off many dishes, choose **Remove** at the top of the same window. You can undo both in **History and undo**.

## Good to know

- A dish you add to a category later does not get its add-ons by itself. Use the window again, or duplicate a dish that has them.
- Prices are always recalculated on the server at checkout, and selections that break your Min/Max rules are rejected.
- To add or change sizes and add-ons of many dishes at once, you can also use the sheets of the menu file. See [Menu tools](help:menu-bulk-import-export).
