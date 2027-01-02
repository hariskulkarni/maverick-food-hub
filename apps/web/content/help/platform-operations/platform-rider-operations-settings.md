---
title: Platform team: rider operations settings (super admin)
summary: For Flavrly super admins. What each platform-wide rider rule on Riders & dispatch → Rider settings does, its default, and who it affects before you change it.
audience: ALL
appArea: platform.rider-settings
tags: super admin, platform, rider settings, kyc gate, training gate, concurrent orders, order cap, earnings goals, dispatch, jit
related: rider-kyc-documents, rider-training
language: en
---
This page is for the Flavrly platform team. Only a **Super Admin** can open **Riders & dispatch → Rider settings** or change these values. Restaurants and riders cannot see or change them.

Every save takes effect straight away for all riders and is recorded in **Access & system → Audit log** as `platform.rider-settings.update`, with the values before and after.

## KYC gate (default: on)

When on, a rider can only go online, claim an order from the pool, accept a batch invitation or be assigned by a restaurant when all four required documents are **approved** and **not expired**: an identity document (Aadhaar or PAN), driving licence, vehicle RC and vehicle insurance. A rider with a bicycle only needs the identity document.

- Ask riders to renew before the expiry date. The nightly check marks a document **Expired** on the first night after its date, and an expired document does not count. There are no extra days. An order that the rider already has can always be finished.
- **A document is missing or rejected**: a rider who is already online stays online but gets no new orders. After going offline, they can't go online again until their documents are approved.
- **A document expires**: the nightly check takes the rider offline. It also texts them which document to renew, when text messages other than login codes are switched on.

Before you switch it, the page shows how many active riders fail the check right now, how many of them are online, and which documents are missing. A confirmation step appears both when turning it on and when turning it off. Keep it on unless you have a clear reason.

## Safety training gate (default: off)

When on, a rider can't go online until they have passed every required rider training module marked **Blocks going online**, at its current version. It is checked only when the rider taps **Go online**: riders already online are not pushed offline, and going offline is never blocked.

The page shows how many active riders are missing such a module before you confirm. Manage the modules on **Riders & dispatch → Training modules**.

## Concurrent order cap (default: 2, allowed 1–10)

The most deliveries one rider can hold at once (assigned, accepted or picked up). It applies to pool claims, batch add-ons and restaurant assignments. Lowering it never takes orders away from a rider: they simply can't take new ones until they are under the limit.

## Cash (COD) limit per rider (default: ₹3,000, allowed ₹500 to ₹50,000)

A rider who carries this much cash gets no more cash orders until the cash is handed in and settled. Dedicated riders have no limit, and a rider with no cash can always take one cash order.

## Rain mode (default: off)

While it is on, every order a rider takes pays the rain bonus set in **Rider pay & growth → Payout rules**, in every city. It stays on until you turn it off. Orders taken before you switch it on are not changed.

## Rider earnings goals (defaults: ₹1,500 a day, ₹9,000 a week)

The daily and weekly targets shown as progress bars on the rider app's **Earnings** tab. They are motivation only and don't change pay, incentives or payouts. The daily goal can be up to ₹1,00,000 and the weekly goal up to ₹10,00,000.

## Rider referral bonus (default: ₹500, up to ₹10,000)

The amount a rider is promised for each friend they refer. A change applies to new referrals. Referrals already on the list keep the amount they were made with.

## Dispatch timing (JIT invitations)

Whether riders are invited before the food is ready, and the buffer, speed and range used to time it, are set on **Riders & dispatch → Dispatch insights**, next to the dispatch numbers they affect. The rider settings page links there.

