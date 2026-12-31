---
title: Connect messaging, email and other services
summary: Connect your own SMS, WhatsApp, email and other accounts in Settings > Integrations, test them, and know what the statuses mean.
audience: RESTAURANT_ADMIN
appArea: admin.settings
tags: integrations, sms, whatsapp, email, smtp, credentials, connect, disconnect, test connection
related: restaurant-razorpay-setup, novaryq-pos-integration, restaurant-google-reviews-setup, restaurant-activity-log
language: en
---
## What it is

An integration connects Flavrly to an account you have with another company, such as an SMS or email provider. You find the cards in two places. They are the same cards:

- **Settings > Integrations**
- **Storefront CMS > Integrations**

You need an integration only if you want to use your own account with that company.

## Connect a service

![The first step of connecting a service](/tutorials/help-integration.webp)

1. Tap **Configure** on the card.
2. Read the overview and tap **Get started**.
3. Fill in the details from your account with that company. Fields with a star are required.
4. Tap **Test connection**.
5. When you see **Connection verified**, tap **Save & enable**.

Nothing is saved if the test fails. Tap **Edit values**, correct the details and test again.

## Razorpay and POS

- **Razorpay** has its own guided setup. Tap **Set up** on the card, or see [Connect Razorpay](help:restaurant-razorpay-setup).
- **Novaryq POS** is explained in [Novaryq POS integration](help:novaryq-pos-integration).

## What the statuses mean

- **Not configured**: nothing is connected.
- **Connected**: the last test worked.
- **Test failed**: the card shows the reason. Tap the button on the card and check the details.

## Change or disconnect

Tap **Manage** on a connected card to enter new details or to disconnect. Whatever uses the service stops working until you connect it again. If you disconnect the payment gateway, customers cannot pay online.

## Good to know

- After you save, a secret is never shown in full again. You see only the last 4 characters.
- Never send keys or passwords by chat or email. Flavrly support does not need them.
- Under **Storefront CMS > Integrations** you also find the **Notifications log**, with messages sent to customers, riders and staff.
