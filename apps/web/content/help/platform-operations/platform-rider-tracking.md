---
title: Platform team: live map, rider phones and route replay
summary: For the Flavrly platform team. What the live map, the phone status page and the route replay show, and what to do when a rider goes silent.
audience: ALL
appArea: platform.riders
tags: super admin, platform, live map, rider tracking, phone status, device, battery, last known, route, replay
related: platform-rider-operations-settings, rider-location-and-device-info
language: en
---
This page is for the Flavrly platform team. Riders are told about this tracking in the app and in the rider agreement. It works only while they are on duty.

## When a rider goes silent

1. Open **Platform → Live tracking**. The list beside the map puts riders who need help first.
2. Choose the rider. The panel shows the last contact and the last GPS fix as two times. They can differ.
3. Read the reason and the action, for example **Power saver is on**. Call the rider and say what to change.

| State | Meaning |
|---|---|
| Live | Contact in the last 2 minutes |
| Signal late | 2 to 5 minutes without contact |
| Signal lost | More than 5 minutes without contact |
| Off duty | The rider is offline. This is not a fault |

Phone status explains a silence. Never use a low battery or a phone setting against a rider.

## On the live map

- **Last known places** shows off-duty riders as small grey pins with the age of the position.
- A blue circle shows how inaccurate a GPS fix is. Fixes worse than 100 metres are left out of routes.
- Recent GPS points load only when you switch on **Show breadcrumb trail**.

## All phones on one page

**Platform → Riders → Phone status of riders** lists every active rider. Filter by low battery, old app or lost signal, or download a **CSV**.

## Replay a route

Open a rider's **Insights** page. Choose **Path** next to a delivery, or **Last 12 h shift path**. Play it at 1×, 2× or 4×. A dashed grey line means there was no signal, so the way between is not known. Tap an order event to jump to it.

## Good to know

- Opening a rider's route or phone history, and every download, is written to **Platform → Audit log**.
- Restaurants and customers never see phone status, GPS accuracy or last known places.
- Older rider apps send fewer details. Missing details are not shown.
