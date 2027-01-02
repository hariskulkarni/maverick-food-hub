/**
 * More starter modules for restaurant admins: getting started, orders and bookings, delivery and
 * team, storefront and promotions, payments and settlement. All optional, English only.
 */
import type { SeedModule } from '../types';

export const STAFF_MORE_MODULES: SeedModule[] = [
  {
    slug: 'admin-getting-started',
    title: 'Getting started: sign in, set up and go live',
    summary: 'Sign in safely, finish the setup guide, set your branch hours, pass the go-live checks and find help.',
    category: 'RESTAURANT_OPS',
    audience: 'RESTAURANT_ADMIN',
    isRequired: false,
    durationMin: 10,
    order: 240,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 14,
    lessons: [
      {
        kind: 'TEXT',
        title: 'Signing in with the authenticator app',
        body: `## Before your first sign-in

You need two things: the email and temporary password Flavrly gave you, and an authenticator app on your phone. The app shows a new 6-digit code every few seconds.

## The first time

1. Open portal.flavrly.in and choose **Restaurant Staff**.
2. Enter your **Email** and **Password**, then press **Continue**.
3. If you are asked for a **New password**, choose one with at least 12 characters. Type it again and press **Save & continue**.
4. Scan the QR code with your authenticator app.
5. Type the 6-digit code from the app and press **Verify & enable**.
6. You now see your recovery codes. Press **Copy codes** and keep them somewhere safe. They are shown only once.

## Every time after that

Enter your email and password, press **Continue**, type the **Authenticator code** and press **Verify & sign in**.

![The sign-in page asking for the authenticator code](/tutorials/staff-b-signin-code.webp)

## If you lose your phone

Choose **Lost your authenticator? Use a recovery code** and type one of your saved codes. Each code works once. If you have none left, ask the Flavrly platform team to reset your authenticator.

## One device at a time

An owner or manager login works on one device at a time. Signing in on a second device signs out the first. Give each person their own login.`,
      },
      {
        kind: 'TEXT',
        title: 'The setup guide',
        body: `## Ten short steps

Open **Setup guide** in the menu. It covers everything a new restaurant needs:

1. Business profile and branding
2. Legal and compliance
3. Branch and opening hours
4. Menu
5. Delivery zones and fees
6. Staff and roles
7. Payments
8. Notification channels
9. Storefront and QR
10. Readiness check and go live

## How it works

- Your progress saves automatically. You can leave and come back.
- Press **Next** and **Back** to move between steps.
- Steps 6 to 9 have **Skip for now**. Come back to them when you are ready.

## Have these ready

- Your logo and a contact phone number
- The FSSAI licence number for every branch, with its expiry date if it has one
- Your GSTIN, if you have one
- Your address and opening hours`,
      },
      {
        kind: 'TEXT',
        title: 'Branch details and opening hours',
        body: `## Your address and map pin

The map pin decides how far away a customer is, so it must sit on your kitchen.

1. In the setup guide, open the branch step.
2. Fill in the address.
3. Paste your address, a Google Maps link or coordinates into **Find your entrance**.
4. Press **Check this spot in Google Maps** to make sure it is your kitchen.

## Opening hours

- Press **11:00–23:00 daily** to fill the whole week, then change what is different.
- Set one day and press **Copy to all days** to repeat it.
- If you close after midnight, enter the closing time as it is. A closing time earlier than the opening time means the next morning.

## Later changes

Go to **Settings**, then **Branches**. Change what you need and press **Save branch**. The **Accepting orders** switch there stops orders for that branch until you turn it on again. For a short break, use **Pause orders** on the Orders page instead.`,
      },
      {
        kind: 'TEXT',
        title: 'Going live and finding help',
        body: `## The readiness check

The last step lists what is done and what is missing.

![The readiness check with required and recommended items](/tutorials/staff-b-readiness.webp)

These are required:

- Restaurant name and contact phone
- At least one active branch with an address and map pin
- A valid FSSAI licence for every branch: 14 digits and not expired, or without an end date and seen as active on FoSCoS
- Opening hours
- At least one dish that is available and priced above ₹0
- A delivery area

A logo, GSTIN, a kitchen or manager login and a QR code are recommended. They do not stop you.

Fix what is missing, press **Re-check**, then press **Go live**. Customers cannot see your restaurant or order from it until you do. A restaurant that was already open stays open.

Flavrly can also put the whole platform in test mode for a while. Every page then shows a **Test mode** notice, new orders have a code that starts with **TEST-** and are marked **Test**, and no real money is taken. Do not cook or hand over food for a test order. When the notice is gone, new orders are real.

## Finding help

Open **Help center** in the menu and type a few words in the search box. At the end of an article you can say if it helped. If you are still stuck, choose **Contact support**.

Add the order code if your question is about an order. Never send a password, a sign-in code or a payment key.

## Report a bug

If a page or button does not work, tap the small bug tab on the right edge of the screen. It takes a picture of the page. Write what went wrong and tap **Send report**. Passwords and codes are covered in the picture. Use **Remove** if the picture shows something you do not want to send.`,
      },
      {
        kind: 'CHECKLIST',
        title: 'First week checklist',
        body: `## Tick these off

Do them in order. Each one takes a few minutes.`,
        checklistItems: [
          'I signed in with my own login and authenticator app.',
          'My recovery codes are saved in a safe place, away from my phone.',
          'The map pin sits on my kitchen.',
          'Opening hours are right for every day of the week.',
          'Every required item in the readiness check is done.',
          'I know where to find the Help center.',
        ],
      },
    ],
    questions: [
      {
        prompt: 'When can you see your recovery codes?',
        options: ['Any time, in Settings', 'Every time you sign in', 'Only once, when you set up the authenticator', 'After you contact support'],
        correctIndex: 2,
        explanation: 'They are shown once. Copy them and keep them safe before you continue.',
      },
      {
        prompt: 'You sign in as a manager on a second device. What happens?',
        options: ['The first device is signed out', 'Both devices stay signed in', 'Your account is closed'],
        correctIndex: 0,
        explanation: 'An owner or manager login works on one device at a time.',
      },
      {
        prompt: 'You open at 18:00 and close at 01:00. How do you enter this?',
        options: ['Close at 23:59 and lose the last hour', 'Leave the day closed', 'Ask support to enter it', 'Open 18:00, close 01:00'],
        correctIndex: 3,
        explanation: 'A closing time earlier than the opening time means the next morning.',
      },
      {
        prompt: 'Which of these stops you from going live?',
        options: ['No logo', 'An expired FSSAI licence', 'No GSTIN', 'No QR code'],
        correctIndex: 1,
        explanation: 'A valid FSSAI licence is required for every branch. The other three are only recommended.',
      },
      {
        prompt: 'You contact support about an order. What should you send?',
        options: ['Your password', 'Your 6-digit code', 'The order code', 'Your payment key'],
        correctIndex: 2,
        explanation: 'The order code helps support find the order. Never share passwords, codes or keys.',
      },
    ],
  },
  {
    slug: 'admin-orders-kitchen-bookings',
    title: 'Orders, kitchen settings and table bookings',
    summary: 'Handle orders from first alert to handover, know what happens to refunds, set up kitchen sounds and tickets, and manage bookings.',
    category: 'RESTAURANT_OPS',
    audience: 'RESTAURANT_ADMIN',
    isRequired: false,
    durationMin: 12,
    order: 250,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 14,
    lessons: [
      {
        kind: 'TEXT',
        title: 'From new order to handover',
        body: `## A new order arrives

Open **Orders**. A new order shows a red strip at the top and an alert that repeats.

![A new order waiting on the Orders page](/tutorials/staff-b-new-order.webp)

- **Accept** tells the customer you will cook it.
- **Acknowledge** only quiets the reminder. It does not accept the order.

An order nobody accepts is cancelled automatically, normally after 15 minutes. Accept or reject quickly.

## The steps

1. Check **Food ready in** and change the minutes if you need to. Press **Accept**. The customer now sees when the food should be ready.
2. Press **Start preparing** when cooking begins. If you need longer, press **+5 min** or **+10 min**. The customer sees the new time at once.
3. Press **Food ready** when it is packed. For delivery, this also calls a rider.
4. For pickup, check the customer's pickup code, then press **Mark collected**.

If your own staff take an order out and no rider is assigned, use **Delivered by our staff**.

## What the statuses mean

- **Order Received**: waiting for you to accept.
- **Awaiting Payment** or **Payment Failed**: not paid. Do not cook it.
- **Rider Assigned** and **Rider at Restaurant**: someone is coming, or is at your door.
- **Out for Delivery** and **Delivered**: it has left you, or it has arrived.`,
      },
      {
        kind: 'TEXT',
        title: 'Rejecting, cancelling and pausing',
        body: `## Reject

Press **Reject** and confirm. The order is cancelled and you cannot undo it. If one dish is the problem, mark that dish sold out so the next customer cannot order it.

## Cancel

After food is ready, **Cancel order** shows only while no rider is assigned.

## What happens to the money

- **Paid online**: the whole payment goes back. It either starts by itself or waits for Flavrly to review it. The message on your screen tells you which.
- **Cash order**: there is no online payment to return.
- Wallet money and points the customer used are returned too.

Do not promise a customer a date for the refund. Tell them what your screen says.

## Pause when you are too busy

1. On the Orders page, press **Pause orders**.
2. Choose a reason, such as **Too busy** or **Out of stock**.
3. Choose **15 minutes**, **30 minutes**, **1 hour** or **Until I resume**. The pause starts at once.
4. Press **Resume** to open sooner.

A pause stops new orders only. Keep cooking the ones you have.`,
      },
      {
        kind: 'TEXT',
        title: 'Taking an order over the phone',
        body: `## Who may do this

Only restaurant admins and Flavrly admin assistants can take phone orders. If you use a kitchen login and a customer calls with an order, hand the call to an admin. The list shows who took each order.

## While the customer is on the call

Open **Phone orders** and work from top to bottom:

1. Type the customer's mobile number. For a regular customer, **Same again** repeats an earlier order.
2. Choose pickup or delivery. For delivery, check that the address is inside your area before you add dishes.
3. Add the dishes.
4. Read the order aloud from the card. Tick **Customer confirmed** only when they agree.
5. Check that the screen says the text was sent. If it was not, send the payment link on WhatsApp. When WhatsApp opens, you still have to press send there.

Ask the customer to stay on the line until the link reaches them.

## Payment comes first

The kitchen gets the order only after the customer pays. Do not start cooking while the order shows **Not sent**, **Sent**, **Opened** or **Paying**.

If time is running out, the page tells you to call the customer. You can give them more time or send the link again.

## Keep the customer safe

Never ask for a card number, a UPI PIN or a one-time password. The customer pays on their own phone, on the page behind the link.`,
      },
      {
        kind: 'TEXT',
        title: 'Kitchen & KOT settings',
        body: `## Where to find them

Open **Storefront CMS**, then **Kitchen & KOT**. Change what you need and press **Save kitchen settings**.

![The Kitchen and KOT tab with the sound settings](/tutorials/staff-b-kitchen-sounds.webp)

## Sounds

- Set the **Volume** and choose a sound for new orders.
- Choose how often the sound repeats. Every 5 seconds is recommended.
- Turn on the sound for a cancelled order, and pick a different sound from new orders. You can add one for an arriving rider too. Both start off.
- Press **Test sound** and listen from where the cook stands.

The new-order sound stops when the order is accepted on that screen, or when someone presses **Acknowledge**.

If a kitchen screen shows a red bar saying the sound is off, tap the bar.

## Screen

Choose the text size, light or dark colours and how many orders sit in a row. You can also choose when an order turns yellow and then red.

## Ticket

- Pick the paper: 58 mm, 80 mm or A4.
- Choose what to show, how many copies to print and a line for the top or bottom.
- Press **Test print** before service.

The order code, dishes, quantities, options and dish notes always print.

## Your printers

Save each printer once in **Admin > Printers**. **KOT** and **Invoice** then print on it.

1. Open the page on the device next to the printer and tap **Add printer**.
2. Choose the kind: USB, Bluetooth or serial cable, network (Star or Epson), or AirPrint and installed printers.
3. Choose the paper and what it prints: kitchen tickets, bills or both.
4. Tap **Save and test**, then **Print a test**.

USB and Bluetooth need Chrome or Edge. AirPrint and installed printers ask before each print. A network printer's address works like a password: do not share it.

## Print by itself

Edit the printer and set **Print kitchen tickets by itself**. Keep the kitchen screen open. Without a saved printer, use **Auto-print here** on the kitchen screen, on one device only, or every ticket prints twice.`,
      },
      {
        kind: 'TEXT',
        title: 'Table bookings',
        body: `## Turn bookings on

1. Go to **Settings**, then **Order flow**.
2. Switch on **Dine-in reservations**.
3. Set a deposit, a discount and the length of a booking if you use them.
4. Press **Save changes**.
5. Open **Tables**, press **Add table** and enter the name and number of seats.

You cannot delete a table. Make it inactive when you stop using it.

## Handle a booking

Open **Reservations** and use the buttons in order:

- **Confirm** when you can take the guests.
- **Seat** when they arrive.
- **Complete** when they leave.
- **No-show** if they never come.

## Cancelling a booking

**Cancel** asks you first. You can type a reason, then confirm. If the guest paid a deposit, Flavrly does not send it back. You must return it to the guest yourself.`,
      },
      {
        kind: 'CHECKLIST',
        title: 'Before you open',
        body: `## A two-minute check

Do this every day before the first order.`,
        checklistItems: [
          'The Orders page or kitchen screen is open and signed in.',
          'I pressed the test sound button and the cook heard it.',
          'The printer has paper and a test ticket printed clearly.',
          'Auto-print is on for one device only.',
          'Sold-out dishes are marked.',
          'Any old pause is off, and today\'s bookings are confirmed.',
        ],
      },
    ],
    questions: [
      {
        prompt: 'You press Acknowledge on a new order. What have you done?',
        options: ['Accepted the order', 'Quietened the reminder only', 'Rejected the order', 'Called a rider'],
        correctIndex: 1,
        explanation: 'Acknowledge stops the reminder. You still have to press Accept.',
      },
      {
        prompt: 'An order shows Payment Failed. What do you do?',
        options: ['Cook it and collect cash', 'Mark it as delivered', 'Call a rider', 'Do not cook it'],
        correctIndex: 3,
        explanation: 'The order has not been paid, so do not cook it.',
      },
      {
        prompt: 'You reject an order that was paid online. What happens to the payment?',
        options: ['The whole payment goes back, at once or after a Flavrly review', 'You keep it', 'The customer must pay again', 'You return it in cash'],
        correctIndex: 0,
        explanation: 'The refund starts by itself or waits for Flavrly to review it. Your screen tells you which.',
      },
      {
        prompt: 'Every kitchen ticket prints twice, and copies is set to 1. What is the likely cause?',
        options: ['The paper is too wide', 'The volume is too high', 'Auto-print is on for two devices', 'The customer ordered twice'],
        correctIndex: 2,
        explanation: 'Each device with auto-print on prints its own ticket. Keep it on for one device.',
      },
      {
        prompt: 'You cancel a booking that had a deposit. Who returns the deposit?',
        options: ['You do', 'Flavrly does, automatically', 'The bank does', 'Nobody has to'],
        correctIndex: 0,
        explanation: 'Flavrly does not send booking deposits back. Return it to the guest yourself.',
      },
    ],
  },
  {
    slug: 'admin-delivery-and-team',
    title: 'Delivery areas, riders and your team',
    summary: 'Set delivery zones and charges, choose who delivers, follow riders on the map and give each person a safe login.',
    category: 'RESTAURANT_OPS',
    audience: 'RESTAURANT_ADMIN',
    isRequired: false,
    durationMin: 10,
    order: 260,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 30,
    lessons: [
      {
        kind: 'TEXT',
        title: 'Delivery zones and charges',
        body: `## What a zone does

A zone is an area you deliver to, with its own charge and minimum order. Once you have an active zone, its charges replace the base fee and per-km fee of the branch.

## Add a zone

1. Open **Delivery Zones** and press **Add zone**.
2. Give it a name.
3. Choose the type: draw it on the map, use a circle, or list pincodes.
4. Set **Min order (₹)** if you need one.
5. Add the charges, then press **Create zone**.

![Fee brackets and distance tiers in the zone form](/tutorials/staff-b-zone-fees.webp)

## Set the charge

**Fee brackets** set the charge by order value. Example: from ₹0 charge ₹30, from ₹499 charge ₹0. An order of ₹600 is then delivered free.

- Keep a bracket that starts at ₹0. If no bracket fits an order, delivery is refused.
- **Unavailable** refuses delivery for that bracket.

**Distance tiers** add an extra amount for distance, on top of the bracket.

## Check an address

Paste an address or a map link into **Check an address** above the zone map. It shows whether the place is inside each zone.

## When zones overlap

The zone with the lower priority number wins. An address outside every zone uses the **Default zone (fallback)**. If you have no default zone, that address is refused.`,
      },
      {
        kind: 'TEXT',
        title: 'Who delivers: fleet and dedicated riders',
        body: `## Two kinds of riders

- **Fleet riders** deliver for many restaurants.
- **Dedicated riders** deliver for your restaurant. Restaurants in one group share them.

## Choose how orders are sent

Open **Dedicated Riders**, pick a dispatch mode and press **Save dispatch mode**.

- **Fleet only**: orders go to fleet riders. This is the starting choice.
- **Dedicated only**: orders go only to your own riders. If none is free, nobody else is asked.
- **Dedicated first, then fleet**: your riders are asked first. After the number of minutes you set, the fleet is asked too.

Choose the last one if you have your own riders but not enough for a busy evening.

## Add or remove a rider

**Add rider** asks an approved Flavrly rider, by phone number, to ride only for you. The rider has to say yes. For privacy, we do not tell you whether a number belongs to a rider. After a no, you can ask again after 7 days.

In **Fleet only** mode your dedicated riders get none of your orders, so choose one of the other two.

**Remove** sends the rider back to the fleet and tells them. It does not delete their account. If the rider holds cash from your orders, take it first and tick that you have received it.

Flavrly sends each order according to your mode. If an order still has no rider, an admin can choose one: open **Live tracking** and press **Assign** next to the order.`,
      },
      {
        kind: 'TEXT',
        title: 'Live tracking',
        body: `## See where your orders are

Open **Live tracking** during service. The map shows riders and the orders they carry. The numbers at the top show:

- **Online**: riders who are working now.
- **Awaiting pickup**: riders on their way to you, or an order offered to a rider who has not accepted yet.
- **On delivery**: riders who have the food and are going to the customer.
- **Signal lost**: riders whose phone has sent nothing for more than 2 minutes.

## Find a place

Paste an address, a map link or coordinates into **Find a place** above the map. You see the place, the nearest online riders, and buttons to copy or open it in Google Maps.

## What to do

- **Awaiting pickup stays high**: have the food packed, so riders can leave as soon as they arrive.
- **Signal lost**: wait a little. A rider may be in a lift or a basement.
- **A rider is online without a location**: ask them to turn on location for the rider app.

Do not press a rider to hurry. A late order is better than an accident.`,
      },
      {
        kind: 'TEXT',
        title: 'Team roles and safe logins',
        body: `## Two roles you can give

- **Kitchen staff** can see and accept orders and mark dishes sold out. They cannot change prices or settings, or see reports.
- **Manager (admin)** can run the restaurant. A manager cannot remove the owner or change another manager.

Give the smallest role that lets the person do their work.

![The Team page with staff and their roles](/tutorials/staff-b-team.webp)

## Add someone

1. Open **Team**.
2. Choose the role and enter the name and email. The email becomes their login.
3. For kitchen staff, choose the branch if you have more than one.
4. Press **Add kitchen staff** or **Add manager**.
5. The login is shown once. Press **Copy login details** and give it to that person in private.

The email must not already be used on Flavrly.

## Keep it safe

- One person, one login. Never share yours.
- When someone leaves, remove them the same day. They are signed out at once.
- If someone forgets a password or loses their authenticator, ask the Flavrly platform team to reset it. Do not remove them and add them again with the same email.`,
      },
      {
        kind: 'CHECKLIST',
        title: 'Monthly check',
        body: `## Once a month

These small checks prevent refused orders and unsafe logins.`,
        checklistItems: [
          'Every active zone has a fee bracket that starts at ₹0.',
          'I know which addresses are refused, and that is what I want.',
          'The dispatch mode fits the riders I have.',
          'Everyone on the Team page still works here.',
          'Nobody shares a login.',
        ],
      },
    ],
    questions: [
      {
        prompt: 'A zone charges ₹30 from ₹0 and ₹0 from ₹499. There are no distance tiers. What does an order of ₹600 pay for delivery?',
        options: ['₹30', '₹60', '₹0', 'Delivery is refused'],
        correctIndex: 2,
        explanation: 'The highest bracket the order reaches applies. ₹600 is above ₹499, so delivery is free.',
      },
      {
        prompt: 'You have active zones but no default zone. A customer lives outside all of them. What happens?',
        options: ['Delivery to that address is refused', 'They pay double', 'The nearest zone is used'],
        correctIndex: 0,
        explanation: 'Without a default zone, an address outside your zones cannot order delivery.',
      },
      {
        prompt: 'You have two riders of your own and very busy weekends. Which mode fits best?',
        options: ['Dedicated only', 'Fleet only', 'Pause orders every weekend', 'Dedicated first, then fleet'],
        correctIndex: 3,
        explanation: 'Your riders are asked first, and the fleet helps when they are busy.',
      },
      {
        prompt: 'A new cook needs to accept orders. Which login do you give?',
        options: ['Your own login', 'Kitchen staff', 'Manager (admin)', 'The login of another cook'],
        correctIndex: 1,
        explanation: 'Kitchen staff can accept orders but cannot change prices or settings. Everyone needs their own login.',
      },
      {
        prompt: 'A team member leaves today. What do you do?',
        options: ['Wait until the end of the month', 'Ask them not to sign in', 'Remove them on the Team page today', 'Give their login to the next person'],
        correctIndex: 2,
        explanation: 'Removing them signs them out at once, so they can no longer see your orders.',
      },
    ],
  },
  {
    slug: 'admin-storefront-and-promotions',
    title: 'Your storefront and promotions',
    summary: 'Design your page, print a QR code, and choose the right promotion: coupon, offer, happy hour, combo, gift or suggestion.',
    category: 'RESTAURANT_OPS',
    audience: 'RESTAURANT_ADMIN',
    isRequired: false,
    durationMin: 12,
    order: 270,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 30,
    lessons: [
      {
        kind: 'TEXT',
        title: 'Design your storefront',
        body: `## Where to start

Open **Storefront CMS**, then **Design**. This is the page customers see before they order.

- **Cover**: choose **Single cover image** or **Carousel (multiple slides)**. Use a real photo of your food.
- **Identity**: your logo and name.
- **Theme**: your colours.
- **Announcement bar**: one short line at the top, such as a holiday notice.
- **Menu layout**: how your dishes are shown.

## Save and check

1. Press **Save storefront design**. Customers see the change at once. There is no draft and no undo.
2. If you moved categories or dishes, press **Save menu order** too. It saves separately.
3. Press **Preview live storefront** and look at it on a phone.

Change one thing at a time. If it looks wrong, you will know what to put back.`,
      },
      {
        kind: 'TEXT',
        title: 'Your QR code',
        body: `## Get the code

1. Open **Setup guide** and go to step 9, **Storefront & QR**.
2. Press **Generate my QR code**.
3. Press **Print this page**.

![The QR code step in the setup guide](/tutorials/staff-b-order-qr.webp)

## Use it well

- Print it at least 3 × 3 cm.
- Put it on tables, the counter, menus and delivery bags.
- Scan it with your own phone before you print many copies.

Flavrly counts the scans and the orders that come from the code.

## A code for one campaign

For a leaflet or an event, open **Coupon Campaigns** and press **New campaign**. The campaign has its own QR code and poster, and its own report. You can then see if the leaflet worked.`,
      },
      {
        kind: 'TEXT',
        title: 'Coupons, offers and happy hours',
        body: `## Coupon: the customer types a code

Use it for a leaflet, a message or a thank you.

1. Open **Coupons** and press **New coupon**.
2. Enter the code and choose a flat amount or a percentage.
3. For a percentage, set a cap. Example: 20% off, up to ₹100.
4. Set the minimum order, the limit per customer, the total limit and the dates.
5. Press **Create coupon**.

![The new coupon form](/tutorials/staff-b-coupon-form.webp)

## Offer: works by itself or with a code

Open **Offers** and press **New offer**. Use an offer for "buy one, get one", a free item, or a deal for first or repeat customers. Turn on **Auto-apply** if customers should not need a code.

## Happy hour: lower prices at set times

Open **Happy Hours** and press **New rule**. Choose the days, the hours and what it covers: the whole restaurant, a category, a dish or a combo. If you leave the hours empty, it runs day and night.

## When more than one fits

The happy hour price comes first. After that the customer gets either your offers or one coupon, whichever saves more. A coupon is never added on top of an offer.`,
      },
      {
        kind: 'TEXT',
        title: 'Combos, gifts and suggestions',
        body: `## Combo

Two or more dishes sold together at one price. Good for a full meal and for bigger orders.

## Freebie

A gift when the order reaches an amount you set. Turn on **Freebies / gifts** in **Settings**, **Order flow** first. Then add the gift dish, the amount and the stock under **Freebies**. If an order reaches two amounts, the higher one wins.

## Cross-sell

Suggests a second dish when the customer picks the first, such as raita with biryani. There is no discount, so it costs you nothing.

## Which one should I use?

- **Quiet afternoons**: a happy hour.
- **Small orders**: a combo, or a gift above a set amount.
- **New customers**: a first-order offer.
- **A leaflet or an event**: a coupon campaign.
- **More sides and drinks**: cross-sell.

## Work out the cost first

Example: a ₹400 order with 20% off costs you ₹80. Check that you still earn after the food cost, then set a cap, an end date and a total limit.`,
      },
      {
        kind: 'CHECKLIST',
        title: 'Before you start a promotion',
        body: `## Check these first

Two minutes here can save you a costly mistake.`,
        checklistItems: [
          'I know which problem this promotion should solve.',
          'I worked out what one order costs me with the discount.',
          'A percentage discount has a cap.',
          'It has an end date, and a limit where the form offers one.',
          'I put a test cart together and saw the right price.',
          'My team knows the promotion is running.',
        ],
      },
    ],
    questions: [
      {
        prompt: 'You press Save storefront design. When do customers see the change?',
        options: ['The next day', 'At once', 'After Flavrly approves it', 'After you press Undo'],
        correctIndex: 1,
        explanation: 'The new design is live as soon as you save. There is no draft, so preview it straight away.',
      },
      {
        prompt: 'Your afternoons are quiet. Which promotion fits best?',
        options: ['A cross-sell', 'A coupon with no end date', 'A happy hour'],
        correctIndex: 2,
        explanation: 'A happy hour lowers prices only at the times you choose.',
      },
      {
        prompt: 'A customer qualifies for an offer and also types a coupon. What do they get?',
        options: ['The one that saves more', 'Both added together', 'Neither', 'Always the coupon'],
        correctIndex: 0,
        explanation: 'A coupon is never added on top of an offer. The customer gets whichever saves more.',
      },
      {
        prompt: 'Why set a cap on a 20% coupon?',
        options: ['To make the code shorter', 'To hide it from customers', 'To make it start sooner', 'To limit what a very large order costs you'],
        correctIndex: 3,
        explanation: 'With a cap of ₹100, the discount never goes above ₹100, however large the order is.',
      },
      {
        prompt: 'You want to know if a leaflet brought orders. What do you use?',
        options: ['A new logo', 'A coupon campaign with its own QR code', 'A longer announcement', 'A lower delivery charge'],
        correctIndex: 1,
        explanation: 'A campaign has its own QR code, poster and report.',
      },
    ],
  },
  {
    slug: 'admin-payments-and-settlement',
    title: 'Payments, refunds and settlements',
    summary: 'How customers pay, how to connect Razorpay, how refunds work, what Flavrly deducts and how to read a settlement.',
    category: 'RESTAURANT_OPS',
    audience: 'RESTAURANT_ADMIN',
    isRequired: false,
    durationMin: 12,
    order: 280,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 30,
    lessons: [
      {
        kind: 'TEXT',
        title: 'How customers pay',
        body: `## Two ways to pay

- **Online**, through Razorpay: UPI, cards, netbanking and wallets.
- **Cash**: to the rider on delivery only.

Pickup orders are always paid online before they reach your kitchen. Do not take cash for them.

Customers can pay online only when online payments are connected for your restaurant.

## The Payments page

Open **Payments** to see each online payment and its status:

- **Paid**: the customer has paid.
- **Waiting for payment**: not finished yet. Do not hand over food for it.
- **Failed**: this try did not go through. Do not cook for it.
- **Refunded**: the money was sent back.

A box at the top tells you if something needs your attention.

## Disputes

A dispute means a customer asked their bank to take a payment back. You answer it in Razorpay, before the deadline shown. Press **Open Razorpay disputes** and send your proof, such as the bill.`,
      },
      {
        kind: 'TEXT',
        title: 'Connecting Razorpay',
        body: `## Before you start

You need your own Razorpay account. Set aside a quiet time and use a computer.

## The six steps

Open **Payments**, then **Razorpay setup**.

1. **Get your keys.** Press **Open Razorpay keys**, create them, then press **I have my keys**.
2. **Paste your keys.** Enter the **Key ID** and **Key Secret** and press **Test these keys**. Nothing is saved yet.
3. **Add the webhook.** This is how Razorpay tells Flavrly that a payment arrived. Press **Create a strong secret for me**, copy the details into Razorpay and tick every event on the list. Then press **I added the webhook**.
4. **Save.** Press **Save and connect**.
5. **Website approval.** Razorpay must approve the website for your account. Flavrly cannot see this, so check it in Razorpay.
6. **Ready check.** Press **Check again** until everything is ready.

![The step where you paste and test your Razorpay keys](/tutorials/staff-b-razorpay-keys.webp)

## Then test it

Place one small order yourself, pay for it and have it refunded. Do this before you tell customers.

## Keep the keys private

Never send the Key Secret or webhook secret to anyone, including support. **Disconnect Razorpay** stops new online payments through these keys, so press it only if you mean to.`,
      },
      {
        kind: 'TEXT',
        title: 'Refunds',
        body: `## How a refund starts

When you reject or cancel an order that was paid online, the refund starts by itself or waits for Flavrly to review it. You cannot start a refund on the Payments page.

## Follow it

Open **Payments**, then **Refunds**.

![The Refunds tab on the Payments page](/tutorials/staff-b-refunds.webp)

- **Sent, waiting for confirmation**: it is on its way.
- **Refunded**: Razorpay has confirmed it.
- **Failed**: the money did not go back. Contact support with the order code.

## Keep a balance

If payments go into your own Razorpay account, refunds leave from that account. Keep enough balance there, or a refund can fail.

## If a customer asks

Tell them the status you see. Do not promise a day, and do not pay the same refund again in cash.`,
      },
      {
        kind: 'TEXT',
        title: 'What Flavrly deducts and how to read a settlement',
        body: `## Two different things

- The **Settlements** tab on the Payments page shows Razorpay sending money to a bank.
- Your **Flavrly settlement** is the statement of what Flavrly owes you, or you owe Flavrly. The Flavrly team prepares it. You do not see it in the admin site.

## What can be deducted

- **Commission** on the food value, after discounts you pay for. It is not charged on tax, packing or delivery.
- **Online payment fee**, only when the customer paid online into Flavrly's account.
- **GST** on those two charges, and **TDS**.

Your own rates are in **Setup guide**, step 7, under **Your payout terms**. Use those, not the example below.

## An example

Food ₹800, packing ₹20, delivery ₹40, your own coupon ₹100 and GST ₹35. The customer pays ₹795 online into Flavrly's account. With 15% commission and a 2% payment fee:

- Commission on ₹700: ₹105.00
- Payment fee on ₹795: ₹15.90
- GST at 18% on those two: ₹21.76
- TDS at 0.1% of ₹860: ₹0.86
- Total deducted: ₹143.52
- Flavrly pays you: ₹651.48

If the ₹795 went into your own Razorpay account, you already have the money. Flavrly charges no payment fee, and you owe Flavrly ₹124.76.

## Read it in this order

1. Check the dates and the number of orders.
2. Check the order value, then each deduction.
3. Look for money you already collected. It is taken off what Flavrly pays.
4. If the result is below zero, you owe Flavrly that amount.

Cancelled orders have no commission. If a line looks wrong, send support the order code.

For any question about tax, ask your accountant. This lesson is not tax advice.`,
      },
      {
        kind: 'TEXT',
        title: 'Cash orders',
        body: `## Who holds the cash?

- **Your counter, your own staff or your dedicated rider**: you have the cash. You owe Flavrly its charges on that order.
- **A fleet rider**: the rider has the cash. It is held back from your settlement until the rider hands it in and it is checked.

## Good habits

- Count the cash with the rider or staff member before they leave.
- Write down the order code for any difference, on the same day.
- Never mark an order as delivered before the customer has it.

Cash orders have no online payment fee. The other charges still apply.`,
      },
      {
        kind: 'CHECKLIST',
        title: 'Weekly money check',
        body: `## Once a week

Ten minutes is enough for most restaurants.`,
        checklistItems: [
          'Nothing on the Payments page needs my attention.',
          'I looked at every failed refund and contacted support.',
          'No dispute is close to its deadline.',
          'My Razorpay balance can cover refunds.',
          'Cash from my counter and my own riders matches the orders.',
          'I sent tax questions to my accountant.',
        ],
      },
    ],
    questions: [
      {
        prompt: 'Someone who says they are from support asks for your Key Secret. What do you do?',
        options: ['Send it by email', 'Read it out on the phone', 'Send half of it', 'Do not share it'],
        correctIndex: 3,
        explanation: 'Never share the Key Secret or webhook secret with anyone, including support.',
      },
      {
        prompt: 'A refund shows Failed. What is the right step?',
        options: ['Contact support with the order code', 'Ignore it', 'Ask the customer to order again', 'Disconnect Razorpay'],
        correctIndex: 0,
        explanation: 'The money did not go back. Support needs the order code to look into it.',
      },
      {
        prompt: 'What is commission worked out on?',
        options: ['The full bill with tax', 'The delivery charge', 'The food value after discounts you pay for', 'The packing charge'],
        correctIndex: 2,
        explanation: 'Commission is on the food value after your own discounts, not on tax, packing or delivery.',
      },
      {
        prompt: 'Your settlement is below zero. What does that mean?',
        options: ['Flavrly lost your orders', 'You owe Flavrly that amount', 'All your orders were refunded', 'Your bank refused the money'],
        correctIndex: 1,
        explanation: 'This happens when you already hold the customers\' money, for example from cash or your own Razorpay account.',
      },
      {
        prompt: 'You are not sure how to record TDS in your books. Who do you ask?',
        options: ['Your accountant', 'The rider', 'The customer'],
        correctIndex: 0,
        explanation: 'Flavrly training does not give tax advice. Your accountant knows your business.',
      },
    ],
  },
];
