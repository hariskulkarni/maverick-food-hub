# SMS templates to register (DLT)

India delivers an SMS only when its text matches a template approved on a DLT portal. Each message
below needs its own template. Until its id is set, that message is **not sent**, and the notification
log records it as failed with the reason. No message is ever sent under another message's template.

## Steps

1. Register your business and sender id (header) on a DLT portal. MSG91 support can help.
2. Register each text below exactly as written, including spaces and full stops. `##VAR1##` is a
   value that changes. DLT portals write a variable in their own style, so ask MSG91 to confirm how
   it must look on your portal.
3. In MSG91, add each approved text as an SMS template with your sender id and its DLT template id.
   Name the variables `VAR1`, `VAR2` and so on, in the order shown. Names are case-sensitive.
4. Put the **MSG91 template id** (not the DLT id) in the env variable shown, then restart the app.
5. Only then set `NOTIFIER_SMS=msg91` and `MSG91_AUTH_KEY`.

Some messages contain a link. Ask MSG91 whether your site address must be whitelisted on the DLT portal.

"Login code" is a backup. The normal login code uses the MSG91 OTP service with `MSG91_TEMPLATE_ID`.

`Flavrly` below is the brand name (`NEXT_PUBLIC_BRAND_NAME`). If you change it, register the texts again.

If you use 2Factor or the Fast2SMS DLT route instead of MSG91, put that provider's template name or
message id in the same env variable. A restaurant's own MSG91, 2Factor or Fast2SMS DLT account is used
only for what a single template can carry, so its other messages use the platform account.

The payment link of a phone order can also go out on WhatsApp by itself. Register this template, in MSG91 or in
Meta's WhatsApp Manager, exactly as written:

| Field | Value |
|---|---|
| Name | `phone_order_pay` |
| Category | Utility |
| Language | English (`en`) |
| Body | Your {{1}} order {{2}} is ready to pay. The total is Rs {{3}}. Please pay by {{4}} so the kitchen can start cooking. We never ask for your PIN or OTP. |
| Body samples | {{1}} `Spice Garden`, {{2}} `ORD-AB12CD`, {{3}} `450`, {{4}} `7:45 pm` |
| Button | Visit website, dynamic URL, text `Pay now` |
| Button URL | `https://flavrly.in/pay?t={{1}}` |
| Button sample | `https://flavrly.in/pay?t=SampleOnlySampleOnlySampleOnly12` |

The button address must be this site's own address followed by `/pay?t={{1}}`. Leave MSG91's click tracking off: it would
put another company's address in front of the payment link.

After Meta approves it, put its name in `WHATSAPP_TEMPLATE_PHONE_ORDER_PAY` and set one of these:

- MSG91: `NOTIFIER_WHATSAPP=msg91`, `MSG91_AUTH_KEY` and `MSG91_WHATSAPP_NUMBER` (the connected number with country code).
- Meta directly: `NOTIFIER_WHATSAPP=meta`, the `META_WHATSAPP_*` settings, and `META_WHATSAPP_TEMPLATE_LANG=en`.

Until then staff send the link from their own phone. With `NOTIFIER_WHATSAPP=msg91` nothing else goes out on WhatsApp: login
codes stay where they are.

Text changed in code must be registered again. The code source is
`apps/web/src/server/notifications/sms-templates.ts`; a test fails when this table differs from it.

| Message | When | Exact text | Env variable |
|---|---|---|---|
| `otp.login` | Login code, only when the MSG91 OTP service itself fails | Your verification code is ##VAR1##. It expires in 5 minutes. | `SMS_TEMPLATE_OTP_LOGIN` |
| `delivery.otp` | Order leaves for delivery | Your delivery code is ##VAR1##. Share only with your Flavrly rider. Order ##VAR2##. | `SMS_TEMPLATE_DELIVERY_OTP` |
| `order.placed` | Order placed | Flavrly: Order ##VAR1## received. We'll start cooking once accepted. | `SMS_TEMPLATE_ORDER_PLACED` |
| `order.placed` | Order placed, bank payment still being checked | Flavrly: Order ##VAR1## is awaiting payment verification. Please do not pay again while confirmation is pending. | `SMS_TEMPLATE_ORDER_AWAITING_PAYMENT` |
| `order.feedback_request` | After delivery | Flavrly: How was order ##VAR1##? Leave quick feedback: ##VAR2## | `SMS_TEMPLATE_ORDER_FEEDBACK` |
| `order.*` | Every other order status change | Flavrly: Order ##VAR1## - ##VAR2##. | `SMS_TEMPLATE_ORDER_STATUS` |
| `phone-order.pay` | To a caller, link to pay for a phone order | ##VAR1##: your order ##VAR2## is ready to pay, Rs ##VAR3##. Pay by ##VAR4##: ##VAR5## We never ask for your PIN or OTP. | `SMS_TEMPLATE_PHONE_ORDER_PAY` |
| `staff.order_unaccepted` | To the restaurant, order still not accepted | Flavrly: Order ##VAR1## at ##VAR2## is still waiting. Please accept or reject it in your orders screen now. | `SMS_TEMPLATE_STAFF_ORDER_UNACCEPTED` |
| `restaurant.approved` | To the owner, application approved | Flavrly: ##VAR1## is approved. Sign in to finish setup: ##VAR2## | `SMS_TEMPLATE_RESTAURANT_APPROVED` |
| `restaurant.rejected` | To the owner, application not approved | Flavrly: Your application for ##VAR1## was not approved. Sign in to see the reason: ##VAR2## | `SMS_TEMPLATE_RESTAURANT_REJECTED` |
| `rider.approved` | Rider approved by the platform | Flavrly: You're approved to ride on the platform. Sign in at ##VAR1## and toggle ONLINE to start claiming orders. | `SMS_TEMPLATE_RIDER_APPROVED_PLATFORM` |
| `rider.approved` | Rider approved by a restaurant | Flavrly: You're approved to ride for ##VAR1##. Sign in at ##VAR2## | `SMS_TEMPLATE_RIDER_APPROVED_RESTAURANT` |
| `rider.kyc.expired` | Rider document expired | Flavrly: your ##VAR1## has expired. Upload the renewed document in the rider app (Profile → KYC documents) to keep receiving orders. | `SMS_TEMPLATE_RIDER_KYC_EXPIRED` |
| `rider.kyc.expiring` | Rider document about to expire | Flavrly: your ##VAR1## expires in ##VAR2##. Upload the renewed document in the rider app to avoid going offline. | `SMS_TEMPLATE_RIDER_KYC_EXPIRING` |
| `rider.sos.emergency_contact` | Rider pressed SOS, to their emergency contacts | Flavrly SOS: ##VAR1## triggered an emergency alert at ##VAR2## IST. Location: ##VAR3## Please call them now; dial 112 if needed. | `SMS_TEMPLATE_RIDER_SOS_CONTACT` |
| `rider.sos.emergency_contact` | Same, when the rider's location is unknown | Flavrly SOS: ##VAR1## triggered an emergency alert at ##VAR2## IST. Location not available. Please call them now; dial 112 if needed. | `SMS_TEMPLATE_RIDER_SOS_CONTACT_NO_LOCATION` |
| `alert.license.expiry` | To the restaurant, FSSAI licence expiring or expired | ##VAR1##: FSSAI licence for ##VAR2## ##VAR3## (##VAR4##). ##VAR5## & re-upload in Admin > Settings. | `SMS_TEMPLATE_FSSAI_EXPIRY` |
| `alert.review.recovery` | To the restaurant, low rating received | ##VAR1##: ##VAR2## was rated ##VAR3##/5. ##VAR4## open service-recovery ticket(s): ##VAR5## | `SMS_TEMPLATE_LOW_RATING` |
| `reviews.negative_alert` | To the restaurant, one low Google review | ##VAR1##: new ##VAR2##* Google review. Reply: ##VAR3## | `SMS_TEMPLATE_REVIEW_NEGATIVE_ONE` |
| `reviews.negative_alert` | To the restaurant, several low Google reviews | ##VAR1##: ##VAR2## new low-rated Google reviews. Reply: ##VAR3## | `SMS_TEMPLATE_REVIEW_NEGATIVE_MANY` |
| `reviews.sla_escalation` | To the restaurant, Google review replies overdue | ##VAR1##: ##VAR2## Google review ##VAR3## overdue (> ##VAR4##h). ##VAR5## | `SMS_TEMPLATE_REVIEW_OVERDUE` |
| `reviews.weekly_digest` | To the restaurant, weekly review summary | ##VAR1## weekly Google: ##VAR2## reviews, avg ##VAR3##, reply rate ##VAR4##%, ##VAR5## overdue. ##VAR6## | `SMS_TEMPLATE_REVIEW_DIGEST` |
| `review.request` | To the customer, review request | How was your ##VAR1## order ##VAR2##? Rate it: ##VAR3## . Stop review requests: ##VAR4## | `SMS_TEMPLATE_REVIEW_REQUEST` |
| `review.request.reminder` | To the customer, review reminder | Quick reminder: how was your ##VAR1## order ##VAR2##? Rate it: ##VAR3## . Stop review requests: ##VAR4## | `SMS_TEMPLATE_REVIEW_REMINDER` |
| `alert.obs` | To platform admins, system alert | Flavrly ##VAR1##: ##VAR2## | `SMS_TEMPLATE_PLATFORM_ALERT` |
