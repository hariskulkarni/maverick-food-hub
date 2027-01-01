/**
 * Starter training library: restaurant staff (KITCHEN + RESTAURANT_ADMIN).
 *
 * App-specific lessons describe Flavrly screens as they exist in code
 * (kitchen board, /admin/menu, /admin/combos, /admin/reviews,
 * /admin/feedback, /admin/reports, admin dashboard). Pictures are in
 * public/tutorials (staff-a-*). Food-safety content is
 * deliberately general good practice; it cites no legal sections or figures.
 */
import type { SeedModule } from '../types';

export const STAFF_MODULES: SeedModule[] = [
  // ─────────────────────────────────────────────────────────────────────────
  // KITCHEN
  // ─────────────────────────────────────────────────────────────────────────
  {
    slug: 'kitchen-fssai-hygiene-basics',
    title: 'FSSAI hygiene basics',
    summary:
      'Personal hygiene, handwashing, clean-as-you-go, safe temperatures, cross-contamination, pest control and cleaning schedules for every Flavrly kitchen.',
    category: 'HYGIENE',
    audience: 'KITCHEN',
    isRequired: true,
    durationMin: 15,
    order: 110,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 14,
    lessons: [
      {
        kind: 'TEXT',
        title: 'Why hygiene matters on Flavrly',
        body: `## Food safety is part of every order

Every restaurant on Flavrly is a food business. In India, food businesses work under the **Food Safety and Standards Act** and the rules set by **FSSAI** (Food Safety and Standards Authority of India). Your restaurant's licence or registration depends on following safe hygiene practices every day.

A customer cannot see your kitchen. They trust that the food in the bag was made safely. One careless moment can make someone ill and damage your restaurant's name.

### What this module covers

- Personal hygiene and handwashing
- Cleaning as you go
- Keeping food at safe temperatures
- Stopping cross-contamination
- Keeping pests out
- Following a cleaning schedule

Your manager and your restaurant's food safety supervisor are your first point of contact for local rules. When in doubt, ask them.`
      },
      {
        kind: 'TEXT',
        title: 'Personal hygiene and handwashing',
        body: `## Start clean, stay clean

### Before your shift

- Wear a clean uniform or apron. Keep outdoor clothes out of the cooking area.
- Cover your hair with a cap or hairnet. Tie back long hair.
- Keep nails short and clean. No nail polish or false nails.
- Remove rings, bangles and watches. Food and germs collect under them.
- If you have fever, vomiting, loose motions or an infected cut, **tell your manager before you start**. Do not handle food.

### How to wash your hands

1. Wet your hands with clean running water.
2. Apply soap.
3. Rub palms, backs of hands, between fingers, thumbs and under nails for at least 20 seconds.
4. Rinse well under running water.
5. Dry with a clean single-use towel or a hand dryer.

### When to wash

- Before starting work and after every break
- After using the toilet
- After touching raw meat, fish, poultry or eggs
- After handling waste or cleaning chemicals
- After touching your face, hair, phone or money
- Between handling raw food and ready-to-eat food

Gloves do not replace handwashing. Wash before you put gloves on, and change gloves whenever you would wash your hands.`
      },
      {
        kind: 'TEXT',
        title: 'Safe temperatures and cross-contamination',
        body: `## Keep hot food hot and cold food cold

Germs grow fastest when food sits at room temperature. This warm middle range is often called the **temperature danger zone**. The goal is simple: keep food out of it as much as possible.

- Store chilled items in the fridge. As general good practice, keep the fridge at or below 5°C.
- Keep cooked food that is waiting to be served hot, not lukewarm.
- Cool leftovers quickly in shallow containers, then refrigerate. Do not leave them on the counter to cool for hours.
- Thaw frozen items in the fridge, not on the counter.
- Reheat food until it is steaming hot all the way through.
- If you are not sure how long food has been sitting out, tell your manager. *When in doubt, throw it out.*

## Stop cross-contamination

Cross-contamination is when germs or allergens move from one food or surface to another.

- Use separate boards and knives for raw meat, fish and vegetables. Follow your kitchen's colour code if you have one.
- Store raw meat and fish on the **lowest** shelf of the fridge, covered, so juices cannot drip onto other food.
- Keep ready-to-eat food away from raw food.
- Clean and sanitise boards, knives and counters after raw food, before you use them again.
- Use clean spoons for tasting. Never put a used spoon back in the pot.`
      },
      {
        kind: 'TEXT',
        title: 'Pest control',
        body: `## Keep pests out

Rats, cockroaches, flies and lizards spread disease. A single sighting can shut a kitchen.

- Keep doors and windows closed or screened.
- Store dry goods in sealed containers, off the floor.
- Clean spills straight away. Do not leave food out overnight.
- Empty bins regularly and keep lids closed.
- Check deliveries for signs of pests before you store them.

### If you see signs of pests

Droppings, gnaw marks, dead insects or a strange smell are all warning signs.

1. Do not ignore it and do not try to hide it.
2. Tell your manager immediately.
3. Move any food that may be affected away from use until your manager decides what to do.

Only trained pest control staff should apply pest control chemicals. Never spray chemicals near open food.`
      },
      {
        kind: 'CHECKLIST',
        title: 'Clean-as-you-go and daily cleaning',
        body: `Clean as you go during service, and follow your kitchen's cleaning schedule so nothing is missed. Use this checklist on every shift.`,
        checklistItems: [
          'Wash hands before starting and after every break',
          'Hair covered, nails short, no jewellery on hands',
          'Fridge running cold; chilled items stored inside, raw meat on the lowest shelf',
          'Separate boards and knives ready for raw and cooked food',
          'Wipe and sanitise counters after each task, not just at the end of the shift',
          'Clean spills on the floor immediately',
          'Bins emptied and lids closed',
          'Dry goods sealed and stored off the floor',
          'Cleaning chemicals stored away from food, in labelled containers',
          'Today\'s tasks on the cleaning schedule signed off'
        ]
      }
    ],
    questions: [
      {
        prompt: 'You wake up with loose motions before a shift. What should you do?',
        options: [
          'Come in and wear gloves',
          'Tell your manager before starting and do not handle food',
          'Work only on packaging',
          'Take medicine and work as normal'
        ],
        correctIndex: 1,
        explanation: 'Staff with stomach illness can spread germs to food. Tell your manager first and stay away from food handling.'
      },
      {
        prompt: 'Where should raw chicken be stored in the fridge?',
        options: [
          'Top shelf, so it is easy to reach',
          'Next to cooked curries',
          'Door shelf',
          'Lowest shelf, covered'
        ],
        correctIndex: 3,
        explanation: 'Storing raw meat covered on the lowest shelf stops juices dripping onto other food.'
      },
      {
        prompt: 'Which statement about the temperature danger zone is correct?',
        options: [
          'Keep hot food hot and cold food cold, and limit time at room temperature',
          'Food is safe at room temperature for a full day',
          'Thawing on the counter is the safest method',
          'Leftovers should cool on the counter overnight'
        ],
        correctIndex: 0,
        explanation: 'Germs grow fastest at room temperature. Keep food hot or cold and cool leftovers quickly.'
      },
      {
        prompt: 'You notice droppings near the rice sacks. What is the right first step?',
        options: [
          'Sweep them up and say nothing',
          'Spray insecticide on the sacks',
          'Tell your manager immediately and keep that stock out of use',
          'Move the sacks to another corner'
        ],
        correctIndex: 2,
        explanation: 'Pest signs must be reported straight away so the manager can act and affected food is not used.'
      },
      {
        prompt: 'Do gloves replace handwashing?',
        options: [
          'Yes, gloves are always enough',
          'Yes, if the gloves are new',
          'Only for vegetarian food',
          'No. Wash hands first and change gloves when you would wash hands'
        ],
        correctIndex: 3,
        explanation: 'Gloves pick up germs too. Wash before wearing them and change them as often as you would wash your hands.'
      }
    ]
  },

  {
    slug: 'kitchen-allergen-handling',
    title: 'Allergen handling',
    summary:
      'Know the common allergens, read customer notes on the Flavrly kitchen board and KOT, keep allergen-free food separate, and never guess.',
    category: 'HYGIENE',
    audience: 'KITCHEN',
    isRequired: true,
    durationMin: 12,
    order: 120,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 14,
    lessons: [
      {
        kind: 'TEXT',
        title: 'What an allergen is',
        body: `## Small amounts, serious reactions

A food allergy is when a person's body reacts badly to a normal food. For some people even a tiny amount, like a few crumbs or a used spoon, can cause a serious reaction that needs urgent medical help.

You cannot cook an allergen away. Heat does not make peanuts or prawns safe for someone who is allergic.

### Common allergens

- Peanuts (groundnuts)
- Tree nuts such as cashew, almond, pistachio and walnut
- Milk and dairy, including paneer, ghee, butter, cream and curd
- Egg
- Gluten and wheat, including atta, maida and suji
- Soy
- Fish
- Shellfish such as prawns, crab and lobster
- Sesame (til)

### Hidden allergens in Indian cooking

Many allergens hide inside gravies, marinades and garnishes. Cashew paste in a korma. Ghee in a dal tadka. Peanuts in a poha. Sesame in a chutney. Wheat in a batter. Know what goes into every dish you make.`
      },
      {
        kind: 'TEXT',
        title: 'Reading customer notes on Flavrly',
        body: `## Where allergy requests appear

Customers can write a note for the restaurant when they order. Many people write allergies there. On your Flavrly kitchen board, the note is on the order card, in a **yellow strip** below the list of dishes. If a single dish has its own note, it is shown under that dish.

The printed kitchen ticket (KOT) shows both. A note on a dish is printed under that dish. The order note is printed at the bottom, after **Notes**.

![A kitchen ticket. The note on a dish is under the dish, and the order note is at the bottom](/tutorials/staff-a-kot-ticket.webp)

Your manager can turn the order note off on the printed ticket. The card on the screen always shows it. So read the card, not only the paper.

### Make it a habit

1. Read every line of the card before you start, including the yellow strip.
2. If a note mentions an allergy, such as "no peanuts" or "nut allergy", tell everyone working on that order.
3. Keep the printed KOT with the order while you cook and pack it.

### What the menu shows customers

In your Flavrly menu, each item has a **Veg or non-veg** mark and a **Spicy level**. There is no separate allergen field. Restaurants describe ingredients in the item **Description**. Vegetarian does not mean allergen-free. A veg dish can still contain milk, nuts, wheat or sesame.`
      },
      {
        kind: 'TEXT',
        title: 'Keeping allergen-free food separate',
        body: `## Prepare it as if it were the only order

When an order has an allergy note:

- Wash your hands and put on fresh gloves.
- Use clean boards, knives, pans and ladles. Do not reuse a spoon that touched another dish.
- Prepare the dish first or in a separate, cleaned area if you can.
- Do not use shared fryer oil if it has been used for items with the allergen.
- Leave off garnishes that contain the allergen, such as cashews, sesame or cream.
- Pack the dish separately and seal it.

### Labelling

- Label the allergy-safe container clearly, for example with the customer's note written on the lid or a sticker.
- Keep it apart from other containers in the bag so it is not confused with another dish.
- Store ingredients in labelled containers in the kitchen so nobody mistakes cashew paste for onion paste.`
      },
      {
        kind: 'TEXT',
        title: 'If you are not sure, do not guess',
        body: `## Never guess about an allergen

If you do not know whether a dish contains an allergen, **do not guess and do not say "it should be fine"**.

1. Stop and tell your manager.
2. Check the recipe and the labels on ready-made ingredients like sauces, masalas and breads.
3. If you still cannot be sure the dish is safe, your manager should contact the customer before the food is sent, so they can choose something else.

It is always better to delay or change an order than to send something that could harm someone.

### If a customer reports a reaction

Tell your manager immediately. Your manager will handle the customer and contact Flavrly Support. Keep the KOT and any remaining ingredients aside so the team can check what happened.`
      },
      {
        kind: 'CHECKLIST',
        title: 'Allergy order checklist',
        body: `Run through this every time an order card or KOT mentions an allergy.`,
        checklistItems: [
          'Read the customer note in the yellow strip and any note under a dish',
          'Told everyone working on the order about the allergy',
          'Washed hands and changed gloves',
          'Used clean boards, knives, pans and spoons',
          'Checked the recipe and ingredient labels for hidden allergens',
          'Left off allergen garnishes',
          'Packed and labelled the dish separately',
          'Asked the manager if anything was unclear'
        ]
      }
    ],
    questions: [
      {
        prompt: 'An order card shows this note: "Nut allergy". The dish normally has cashew paste. What do you do?',
        options: [
          'Make it as usual; a little cashew is fine',
          'Pick out the visible cashews before packing',
          'Tell your manager, because the dish cannot be made safely without changing it, and the customer may need to be contacted',
          'Add extra cream to hide the taste'
        ],
        correctIndex: 2,
        explanation: 'Cashew paste is in the gravy itself. Do not guess; the manager should decide and contact the customer if needed.'
      },
      {
        prompt: 'Where do customer notes appear on the Flavrly kitchen board?',
        options: [
          'In a yellow strip on the order card, below the dishes',
          'Only in the admin reports',
          'They are never shown to the kitchen',
          'Only after the order is marked ready'
        ],
        correctIndex: 0,
        explanation: 'The card always shows the customer note in a yellow strip. A note on one dish is shown under that dish.'
      },
      {
        prompt: 'A dish is marked Vegetarian on the menu. Does that mean it is free of allergens?',
        options: [
          'Yes, veg dishes have no allergens',
          'Yes, unless it is spicy',
          'Only if it is a combo',
          'No. Veg dishes can still contain milk, nuts, wheat or sesame'
        ],
        correctIndex: 3,
        explanation: 'Vegetarian only describes meat and fish. Many veg dishes contain common allergens.'
      },
      {
        prompt: 'Which of these is a common hidden allergen in Indian cooking?',
        options: [
          'Plain boiled water',
          'Ghee in a dal tadka',
          'Fresh coriander',
          'Salt'
        ],
        correctIndex: 1,
        explanation: 'Ghee is a dairy product, so it is a milk allergen.'
      },
      {
        prompt: 'Can cooking at high heat make peanuts safe for someone with a peanut allergy?',
        options: [
          'Yes, frying removes the allergen',
          'Yes, if cooked for more than ten minutes',
          'No. Heat does not remove allergens',
          'Only in a pressure cooker'
        ],
        correctIndex: 2,
        explanation: 'Allergens are not destroyed by cooking. The only safe approach is keeping them out of the dish.'
      }
    ]
  },

  {
    slug: 'kitchen-order-prep-packaging',
    title: 'Order prep and packaging for delivery',
    summary:
      'Check every item against the ticket, seal and spill-proof the bag, keep hot and cold apart, and press Food ready on time so Flavrly riders do not wait.',
    category: 'KITCHEN_OPS',
    audience: 'KITCHEN',
    isRequired: true,
    durationMin: 12,
    order: 130,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 14,
    lessons: [
      {
        kind: 'TEXT',
        title: 'Check against the ticket',
        body: `## The ticket is the source of truth

Missing items and wrong items lead to complaints. One habit catches most of them: check the bag against the ticket before it leaves.

- Count every line on the order card or printed KOT. "2× Veg Biryani" means two.
- Check the size and extras under each dish, for example "Full" or "Extra raita".
- For combos, the kitchen board lists each item inside the combo under the combo name. Pack every one.
- If the card shows a **Free** tag, pack the free item too. The customer expects it.
- Read the customer note and follow it, for example "less spicy" or "no onion".
- Add the cutlery, sauces and sides that come with the dish.

### If something has run out

1. Do not send the order without it. Tell your manager straight away, so they can decide what to do and tell the customer.
2. Open **Sold out** at the top of the kitchen board and switch the dish off. Customers cannot order it until you switch it on again.`
      },
      {
        kind: 'TEXT',
        title: 'Sealing and spill-proofing',
        body: `## The food has to survive the ride

A rider on a two-wheeler goes over speed breakers, potholes and turns. Pack for that.

- Use containers with tight lids that suit the food. Gravies and dals need leak-proof containers.
- Do not overfill. Leave a little space below the lid.
- Seal liquid containers with tape, cling film or a sealing machine if your kitchen has one.
- Pack gravies, raitas and drinks upright.
- Put heavy items at the bottom and light items like breads and salads on top.
- Close the bag securely, using a tamper-evident seal or sticker if your restaurant uses one.

### Keep crisp food crisp

Keep fried and crisp items, like pakoras, dosas and fries, in vented or separate containers so steam does not make them soggy. Pack chutneys and gravies separately instead of pouring them on top.`
      },
      {
        kind: 'TEXT',
        title: 'Hot and cold separation',
        body: `## Keep hot food hot and cold food cold

- Pack hot dishes together and cold items, like desserts, cold drinks, salads and raita, separately.
- Use a separate bag or a divider for cold items when you can.
- Never put ice cream or a cold drink next to a hot biryani.
- Pack hot food last, just before handover, so it does not sit and cool.

Packing hot and cold together spoils both and is a common cause of "cold food" complaints in your restaurant's customer feedback.`
      },
      {
        kind: 'TEXT',
        title: 'Press Food ready on time',
        body: `## Do not make the rider wait

On your Flavrly kitchen board, press **Food ready** only when the order is fully packed, sealed and at the handover point.

For delivery orders, **Food ready** tells Flavrly that a rider can take the order. So:

- Do not press it too early. A rider who comes before the food is packed has to wait.
- Do not press it too late. The bag sits on the counter, the food gets cold and the customer waits longer.

### Handing over

- **Delivery by a rider:** give the bag to the rider. The rider completes the order.
- **Delivery by your own staff:** press **Delivered by our staff** only after the customer has the food. It cannot be undone. Never press it when a Flavrly rider takes the food.
- **Pickup:** ask the customer for their code and compare it with the **Code** on the card. Then press **Mark collected**.
- **Dine-in:** press **Mark served — complete** once the food is at the table.

![A pickup order that is ready. Compare the code, then press Mark collected](/tutorials/staff-a-order-note.webp)

Keep ready orders in one clear handover spot, so riders and staff can find them quickly.`
      },
      {
        kind: 'CHECKLIST',
        title: 'Before you hand over the bag',
        body: `Run through this checklist for every delivery order.`,
        checklistItems: [
          'Every line on the ticket packed, with the right quantity',
          'Combo items and any free item packed',
          'Customer note followed',
          'Lids tight, liquids sealed and upright',
          'Crisp items vented or packed separately',
          'Hot and cold items kept apart',
          'Cutlery, sauces and sides added',
          'Bag closed and sealed',
          'Food ready pressed on the kitchen board only when fully packed'
        ]
      }
    ],
    questions: [
      {
        prompt: 'When should you press Food ready for a delivery order?',
        options: [
          'As soon as cooking starts',
          'When the order is fully packed, sealed and at the handover point',
          'After the rider arrives',
          'At the end of the shift for all orders together'
        ],
        correctIndex: 1,
        explanation: 'After Food ready, a rider can take a delivery order, so the food should be packed and waiting.'
      },
      {
        prompt: 'An order has a hot biryani and a cold kulfi. How should you pack them?',
        options: [
          'In the same container to save space',
          'Kulfi on top of the biryani',
          'Biryani wrapped around the kulfi',
          'Separately, with the cold item kept apart from the hot food'
        ],
        correctIndex: 3,
        explanation: 'Keeping hot and cold apart protects both and avoids cold food complaints.'
      },
      {
        prompt: 'A combo shows three items listed under the combo name on the board. What do you pack?',
        options: [
          'All three items, in the quantities shown',
          'Only the combo name item',
          'Any one of the three',
          'Whatever is ready first'
        ],
        correctIndex: 0,
        explanation: 'The board lists each item inside the combo so the kitchen packs every one of them.'
      },
      {
        prompt: 'One item on the ticket has run out. What should you do?',
        options: [
          'Send the order without it and say nothing',
          'Swap it for something similar without asking',
          'Tell your manager straight away',
          'Cancel the whole order yourself'
        ],
        correctIndex: 2,
        explanation: 'Your manager decides how to handle a missing item and tells the customer. Also switch the dish off on the Sold out page.'
      },
      {
        prompt: 'What is the best way to stop a dal from leaking during delivery?',
        options: [
          'Fill the container to the very top',
          'Pack it lying on its side',
          'Put it under heavy items',
          'Use a leak-proof container, do not overfill, seal it and keep it upright'
        ],
        correctIndex: 3,
        explanation: 'A tight, sealed, upright container with a little headroom is the most spill-proof.'
      }
    ]
  },

  {
    slug: 'kitchen-kot-workflow',
    title: 'Using the Flavrly kitchen board',
    summary:
      'How the Flavrly kitchen board works: the four steps, the red "Sound is off" bar, stopping the alarm, the buttons that move orders, late colours, and printing tickets by hand or automatically.',
    category: 'KITCHEN_OPS',
    audience: 'KITCHEN',
    isRequired: true,
    durationMin: 12,
    order: 140,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 14,
    lessons: [
      {
        kind: 'TEXT',
        title: 'The board and the order cards',
        body: `## Four steps from new to ready

Your Flavrly kitchen board shows every order in the kitchen, in four steps. Each step shows how many orders are in it.

1. **New** - nobody has accepted the order yet.
2. **Accepted** - the order is accepted, but cooking has not started.
3. **Preparing** - the order is being cooked and packed.
4. **Ready** - the order is packed and waiting to be handed over.

On most screens **Ready** is below the other three. Scroll down to see it. Your manager can also put all the steps one below the other.

### What is on each card

- The order code and the customer's name. Your manager can hide the name.
- The minutes since the order came in or, after that, since it was accepted
- **Delivery**, **Pickup** or **Dine-in**, with the table for a booked table and the **Code** for pickup
- A **Scheduled** time if the customer ordered for later
- A **Free** tag if a gift goes with the order
- Each dish with its size, extras and notes, and the items inside any combo
- The customer's note in a yellow strip

### Is the board up to date?

The badge at the top says **Live** when the board is up to date. If it changes to **Synced ... ago**, updates are not arriving. Check the internet and press **Refresh**.

If your account covers more than one restaurant, use the names at the top to see **All** orders or one restaurant.`
      },
      {
        kind: 'TEXT',
        title: 'Sound, the red bar and ACKNOWLEDGE',
        body: `## Make sure you can hear new orders

A new order rings an alarm and shows an orange bar that says **New order — needs attention**. The alarm normally repeats every few seconds.

### If you see a red bar

Browsers block sound until someone touches the page. Then the board shows a red bar: **Sound is off. Tap here to turn it on.** While you see it, new orders make no sound.

1. Open the board at the start of your shift.
2. Look for the red bar.
3. Tap it. The bar goes away and the alarm can ring.

Do this each time you open or reload the board.

![The red bar means that new orders make no sound. Tap it](/tutorials/staff-a-kitchen-sound.webp)

There is also a **Sound on** or **Sound off** button at the top, for this device only. If it says **Sound off**, there is no alarm and no red bar. Press it so that it says **Sound on**. Turn up the volume of the tablet or computer too.

### Stop the alarm

The alarm for an order stops when you:

- press **Accept order** or **Reject** on this screen, or
- press **ACKNOWLEDGE** on the orange bar

**ACKNOWLEDGE** only stops the alarm. It does not accept the order. You still need to press **Accept order** on the card.

If someone accepts the order on another device, the alarm here can carry on. Press **ACKNOWLEDGE** to stop it.

### Other sounds

Your manager chooses the sound, its volume and how often it repeats. They can also turn on a sound for a cancelled order. A message on the screen tells you which order to stop cooking.`
      },
      {
        kind: 'TEXT',
        title: 'Moving an order along',
        body: `## One step at a time

1. In **New**, check that you can make every dish. Look at **Food ready in**. The minutes are filled in for you. Change them if you need more or less time. Then press **Accept order**.
2. In **Accepted**, press **Start preparing** when cooking begins.
3. In **Preparing**, press **Food ready** when the order is fully packed. For a delivery order, a rider can now take it.
4. In **Ready**, hand the order over. Press **Mark collected** for pickup or **Mark served — complete** for dine-in.

A delivery order leaves the board when the rider takes the food. **Delivered by our staff** is only for orders that your own staff took to the customer.

### The customer sees your time

After you accept, the customer sees a live timer and when the food should be ready. The card shows the same time, for example **Ready by 7:45 pm**.

- Need longer? Press **+5 min** or **+10 min** on the card. The customer sees the new time at once.
- If the time passes, the customer reads that the food is taking a little longer than expected.
- For a scheduled order, you choose the minutes when you press **Start preparing**.

### If you cannot make an order

In **New**, press **Reject** and confirm. The order is cancelled. If the customer has paid, the refund starts, or Flavrly reviews it first. You cannot undo this.

After an order is accepted, the kitchen has no reject button. Tell your manager straight away.

### Things to know

- Accept quickly. An order that nobody accepts is cancelled automatically, normally after 15 minutes.
- If your restaurant uses auto-accept, new orders go straight to **Accepted**. The alarm still rings. Press **ACKNOWLEDGE** or **Start preparing** to stop it.
- Your manager can also accept orders on the admin **Orders** page. Both screens show the same order.

### When a dish runs out

Press **Sold out** at the top, find the dish and switch it off. Customers cannot order it until you switch it on again. It stays off the next day too, so check this page at the start of each day.`
      },
      {
        kind: 'TEXT',
        title: 'Late orders: yellow and red cards',
        body: `## Red cards first

A card that has waited too long gets a coloured outline and a warning sign next to the minutes.

![A late order has a red outline and red minutes](/tutorials/staff-a-kitchen-late.webp)

With the standard setting, there is only red:

- A **New** order turns red after 5 minutes.
- An **Accepted** or **Preparing** order turns red 25 minutes after it was accepted.

### Your manager can change this

Your manager can choose other times, for example yellow after 10 minutes and red after 15. Then **yellow** means "hurry" and **red** means "late". Ask which times your kitchen uses.

Cards in **Ready** never change colour. Look at them yourself, so that no food is forgotten.

### What to do

1. Work on red cards first, then yellow ones.
2. Accept a late **New** order at once, or reject it if you cannot make it.
3. If an order needs more time, press **+5 min** or **+10 min** so the customer knows.
4. If an order will be very late, tell your manager so they can call the customer.`
      },
      {
        kind: 'TEXT',
        title: 'Printing kitchen tickets',
        body: `## Print one ticket

KOT means kitchen order ticket.

Press **KOT** on the card.

- If your manager saved a receipt printer, the ticket prints on it at once.
- If the saved printer is an AirPrint or installed printer, or no printer is saved, the print window opens. Choose your printer and print.

Your manager adds printers in **Admin > Printers**. Kitchen staff can print on them but cannot change them.

You can print a ticket again at any time. The ticket always shows the order code, the dishes, quantities, sizes, extras and notes on a dish. Your manager chooses the paper, the text size, the copies and the other details.

If an order was cancelled, its ticket says **CANCELLED** at the top. Do not cook it.

## Print automatically

If a saved printer prints by itself, the board says so at the top and names the printer. You have nothing to set. Keep the board open.

If no saved printer does this, use **Auto-print here** at the top of the board. It works only on the device where you set it, and it starts **Off**.

1. Use the one device next to the printer.
2. Set **Auto-print here** to **New orders** or **Accepted orders**.
3. Keep the board open on that device.

- **New orders** prints when an order arrives.
- **Accepted orders** prints when an order is accepted. Choose this if you do not want tickets for orders you reject.

Each order prints once. Orders that are already on the board are not printed.

Leave **Auto-print here** off on every other device. If two devices have it on, each one prints, and the kitchen may cook the same order twice.

When the print window is used, the browser asks before each print, unless the computer runs Chrome in kiosk printing mode.

## If a ticket does not print

Read the message on the screen. It names the problem, such as **Out of paper** or a printer that is not connected. Tap **Print another way** to open the ticket in the print window, or press **KOT** on the card again.`
      },
      {
        kind: 'CHECKLIST',
        title: 'Kitchen board shift checklist',
        body: `Set up the board at the start of every shift and keep it running.`,
        checklistItems: [
          'Kitchen board open on a screen the whole team can see',
          'Red "Sound is off" bar tapped, if it was there',
          'Button says Sound on, and the device volume is up',
          'Badge says Live',
          'Printer on, with paper. Without a saved printer: Auto-print here set on one device only',
          'Sold out page checked, and dishes back in stock switched on',
          'New orders accepted quickly, not only acknowledged',
          'Customer note read on every order',
          'Food ready pressed only when the order is packed',
          'Red and yellow cards dealt with first'
        ]
      }
    ],
    questions: [
      {
        prompt: 'You open the board and see a red bar: "Sound is off. Tap here to turn it on." What do you do?',
        options: [
          'Tap the bar, so that new orders can ring',
          'Ignore it, because orders still ring',
          'Close the board and wait for a call',
          'Reject the next order'
        ],
        correctIndex: 0,
        explanation: 'The browser is blocking sound. New orders make no sound until you tap the bar.'
      },
      {
        prompt: 'You press ACKNOWLEDGE on the new-order bar. What happens?',
        options: [
          'The order is accepted',
          'The order is cancelled',
          'The alarm stops, but you still need to press Accept order on the card',
          'The order moves to Ready'
        ],
        correctIndex: 2,
        explanation: 'ACKNOWLEDGE only stops the alarm. Accepting is a separate button on the card.'
      },
      {
        prompt: 'Your kitchen has three screens and one printer. Where do you turn on Auto-print here?',
        options: [
          'On all three screens',
          'On the manager\'s phone',
          'On two screens, in case one fails',
          'Only on the one device next to the printer'
        ],
        correctIndex: 3,
        explanation: 'Every device with auto-print on prints its own ticket. One device means one ticket for each order.'
      },
      {
        prompt: 'Which button do you press when a delivery order is packed and sealed?',
        options: [
          'Start preparing',
          'Food ready',
          'Delivered by our staff',
          'KOT'
        ],
        correctIndex: 1,
        explanation: 'Food ready moves the order to Ready, and a rider can take it. Delivered by our staff is only for orders your own staff took to the customer.'
      },
      {
        prompt: 'A card has turned red. What does that mean?',
        options: [
          'The customer cancelled',
          'The order is paid',
          'The order is a combo',
          'The order has waited too long and needs attention first'
        ],
        correctIndex: 3,
        explanation: 'Red means late. Your manager can choose after how many minutes a card turns yellow or red.'
      }
    ]
  },

  // ─────────────────────────────────────────────────────────────────────────
  // RESTAURANT_ADMIN
  // ─────────────────────────────────────────────────────────────────────────
  {
    slug: 'admin-menu-management',
    title: 'Managing your menu',
    summary:
      'Add and edit items and categories, set prices and availability, upload photos, add sizes and add-ons, build combos and change many dishes at once in your Flavrly admin.',
    category: 'RESTAURANT_OPS',
    audience: 'RESTAURANT_ADMIN',
    isRequired: true,
    durationMin: 15,
    order: 210,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 14,
    lessons: [
      {
        kind: 'TEXT',
        title: 'Categories',
        body: `## Organise your menu

Open **Storefront CMS**, then **Menu**. The page has two tabs: **Items** and **Categories**. Each tab shows a count.

![The menu page: 1 dishes, 2 categories, 3 new dish, 4 select a dish, 5 show or hide it](/tutorials/staff-a-menu.webp)

### Add a category

On the **Categories** tab, type a name in **New category name** and press **Add**. Examples: Starters, Biryani, Breads, Desserts, Beverages.

### Turn a category on or off

Each category has a switch. Use the **More actions** menu for two bulk options:

- **Disable category + all items** - hides the category and everything in it
- **Enable category + all items** - brings them all back. This also switches on dishes that you had hidden because they ran out, so check them afterwards.

### Category schedules

Use a schedule to sell a category only at certain times, for example breakfast in the morning.

1. Press **Set schedule** on the category and turn the schedule on.
2. Pick a preset such as **Breakfast** or **Lunch**, or choose a day and press **Add window**.
3. Use **Copy to all 7 days** if every day is the same.
4. Press **Save schedule**.

Each window must end later than it starts, so it cannot run past midnight. The category badge shows whether it is **Available now**, in **Off-hours**, **Always on** or **Disabled**.

### Rename, reorder, merge or delete

- The pencil icon changes the name and the photo.
- Drag a category, or use the up and down arrows. Customers see this order.
- **More actions** also has **Duplicate category**, and **Merge into another category**, which moves all items and removes the empty category.
- If you delete a category that has items, you choose which category they move to. No item is deleted.`
      },
      {
        kind: 'TEXT',
        title: 'Items, prices and photos',
        body: `## Add or edit an item

On the **Items** tab, press **New item**, or press the pencil icon on an existing item to edit it. The item form has:

- **Photo** - upload a clear, well-lit photo of the actual dish
- **Name**
- **Description** - say what is in it. The form prompts you with "What's in it? Any allergens?"
- **Price (₹)**
- **Prep time (min)** - from 1 to 180
- **Category**
- **Spicy level** - Mild or one to three chillies
- **Veg or non-veg** - egg counts as non-veg
- Switches for **Available**, **Popular** and **Recommended**

Press **Create item** for a new item or **Save changes** for an edit.

### Sizes and add-ons

Save the item first. Then open it again to see more sections:

- **Sizes / variants** - for example Half and Full. The price of a size **replaces** the item price. **Suggest sizes** adds common sizes, so set their prices.
- **Add-on groups** - for example "Add-ons" with options like "Extra cheese". The **+ Price (₹)** is **added** to the item price. Set **Min** and **Max** for how many options a customer can pick. Turn on **Required** if they must choose.

![1 suggest sizes, 2 add a size, 3 add an option, 4 add a group](/tutorials/staff-a-menu-sizes.webp)

The item also has an **Availability schedule** section. Checkout does not use it yet. To sell a dish only at certain times, put it in a category with a schedule, or use the **Available** switch.

### Good practice

- Write descriptions that list key ingredients and allergens. There is no separate allergen field, so the description is where customers look.
- Check the veg or non-veg mark carefully on every item.
- Keep prices and photos accurate to what you actually serve.`
      },
      {
        kind: 'TEXT',
        title: 'Availability and bulk actions',
        body: `## Sold out? Hide it

Each item row has a switch showing **Available** or **Hidden**. Flip it to **Hidden** when you run out, so customers cannot order something you cannot make. Flip it back when it is in stock.

Do this as soon as an item runs out. Hiding an item is much better than accepting an order and then calling the customer to say it is not available.

Your kitchen can do the same on the **Sold out** page of the kitchen board. It is the same switch. Flavrly does not count stock and does not switch items back on for you, so check hidden items every morning.

### Bulk actions

Tap a category at the top of the **Items** tab to see only its items. Tick items to select them, or use **Select all** to select everything shown. Then use:

- **Edit selected** - move the items to another category, change prices by an amount or a percentage, mark veg or non-veg, or change spicy level and prep time. You see every old and new price before you save. If a dish has sizes, raising or lowering prices changes the sizes too. Add-on prices stay the same.
- **Make available** / **Make hidden**
- **Mark popular** / **Unmark popular**
- **Mark recommended** / **Unmark recommended**
- **Delete selected**

To edit a whole category in one go, open the **Categories** tab, then **More actions**, then **Select and edit all items**.

### Add many items at once

1. Press **Add many** and choose the category, or choose **New category**.
2. Type a name and a price for each item, and choose **Veg** or **Non-veg**. You can also copy rows from a spreadsheet and paste them into a name box.
3. Press the **Add items** button. If a name is already on your menu, nothing is saved and that row is marked, so you can fix it.

### Copy an item

The **Duplicate** icon makes a copy with the same sizes and add-ons. It stays hidden until you make it available.

### Deleting items

The bin icon deletes one item for good. Items removed with **Delete selected** can be brought back under **History and undo**. Deleting also removes the item from combos and from free gift rules. Past orders keep the item name and price. To stop selling an item for a while, hide it and do not delete it.

### If you use the Novaryq till

If the page says **POS: Novaryq**, the name, price and availability of linked items are managed in Novaryq. You cannot upload a menu file then. You can still change photos, descriptions, sizes and add-ons here.`
      },
      {
        kind: 'TEXT',
        title: 'Combos',
        body: `## Bundle items into a combo

Open **Storefront CMS**, then **Promotions**, then **Combos**. A combo groups two or more menu items into a single bundle with its own price, image and availability switch.

Press **New combo** and fill in:

- **Name** and **Slug** (the short web name)
- **Description**, for example "2 mains + 1 starter + 1 dessert, serves 4."
- **Price** and **Sort order**. Lower numbers come first.
- **Available**
- **Image**
- **Items (pick at least 2)**, with a **Qty** for each

Press **Save**. The Combos page also shows totals such as **Total combos**, **Active** and **Avg combo price**, and lets you search combos or the items inside them.

On the kitchen board, combos appear with each item inside listed underneath, so the kitchen knows exactly what to pack. If an item inside a combo is hidden, customers cannot order the combo. Switch the combo off too, so nobody tries.`
      },
      {
        kind: 'TEXT',
        title: 'Menu tools: Excel, photos, copy and undo',
        body: `## Change many dishes at once

The **Menu tools** box is at the top of the Menu page. If your restaurant has more than one branch, choose the branch first.

### Edit your menu in Excel

1. Press **Download the menu**, choose categories, and open the file in Excel or Google Sheets. It has sheets for categories, items, sizes and add-ons.
2. Change what you need. An empty cell changes nothing. Type **CLEAR** to empty a description or a photo. Leave the **ID** column as it is.
3. A new dish needs a category, a name, a price, and **Veg** or **Non-Veg**. For dishes with egg, type Non-Veg.
4. Press **Upload a menu**, choose the file and press **Check the dishes**.
5. Look at what is new, changed or has a problem, with old and new values. Then press **Save**.

Rows with a problem are not saved. Press **Download the rows to fix**, correct them, and upload that file. Dishes already saved are not added twice.

### Import into one category

Press **Import** on the **Items** tab, or **Import items here** under **More actions** on a category. Your file then needs no Category column. You can also paste rows copied from a spreadsheet.

### Replace

The choice **Replace** also hides dishes that are not in your file, only in the categories you choose. You must confirm how many. Nothing is deleted.

### Add many photos

Name each photo after its dish, press **Add many photos**, check the matches, and save. Keep the page open until it is done.

### Copy to other outlets

Copy some categories or the whole menu to other outlets where you are an admin. You choose whether prices and availability are copied, and you see every change first.

### Give many dishes the same add-ons

1. Choose a category and press **Add-ons** beside **New item**, or press **Add-ons for many dishes** in Menu tools.
2. Type a group name, how many a customer may choose, and the add-ons with their prices. You can also start from a group you already use.
3. Tick whole categories or single dishes.
4. Check the preview and save.

If a dish already has a group with the same name, you choose to update it, replace it or leave it. **Remove** takes a group off many dishes. A dish you add to the category later does not get the add-ons by itself.

### Undo a mistake

**History and undo** keeps your last 20 bulk changes for 30 days. Press **Undo**, check what will change, and confirm. Dishes that already have orders are hidden and not deleted.`
      }
    ],
    questions: [
      {
        prompt: 'Your paneer tikka has run out mid-service. What is the best action in your Flavrly admin?',
        options: [
          'Delete the item',
          'Change its price to zero',
          'Switch the item to Hidden, and switch it back when it is in stock',
          'Leave it and call customers who order it'
        ],
        correctIndex: 2,
        explanation: 'The switch hides the item and keeps its details. It stays hidden until someone switches it back on.'
      },
      {
        prompt: 'Where do you add Half and Full portions with different prices?',
        options: [
          'Sizes / variants, in the item editor after the item is saved',
          'As two separate categories',
          'In the combo editor',
          'In the Reports page'
        ],
        correctIndex: 0,
        explanation: 'Sizes / variants let one item have several sizes. The price of the size replaces the item price.'
      },
      {
        prompt: 'In your menu file, you leave the Description cell of a dish empty and upload it. What happens to its description?',
        options: [
          'It is emptied',
          'The dish is deleted',
          'The upload fails',
          'Nothing. An empty cell changes nothing'
        ],
        correctIndex: 3,
        explanation: 'An empty cell changes nothing. To empty a description, type CLEAR in the cell.'
      },
      {
        prompt: 'How many menu items must a combo contain at minimum?',
        options: [
          'One',
          'Two',
          'Three',
          'Five'
        ],
        correctIndex: 1,
        explanation: 'The combo editor asks you to pick at least 2 menu items.'
      },
      {
        prompt: 'Where should you tell customers that a dish contains nuts or dairy?',
        options: [
          'In the item name only',
          'Nowhere; customers should ask',
          'In the item Description, since there is no separate allergen field',
          'In the Sort order'
        ],
        correctIndex: 2,
        explanation: 'The Description field is where ingredients and allergens are shown; the form prompts "What\'s in it? Any allergens?".'
      }
    ]
  },

  {
    slug: 'admin-reviews-complaints',
    title: 'Handling reviews and complaints',
    summary:
      'Reply to customer feedback and Google reviews from your Flavrly admin, use AI drafts and auto-reply safely, and handle complaints with care.',
    category: 'RESTAURANT_OPS',
    audience: 'RESTAURANT_ADMIN',
    isRequired: true,
    durationMin: 14,
    order: 220,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 5,
    dueDays: 14,
    lessons: [
      {
        kind: 'TEXT',
        title: 'How to reply well',
        body: `## Four steps for every complaint

Every reply is read by the customer and by everyone who reads your reviews later. A calm, helpful reply can win back trust.

1. **Acknowledge** - thank them and show you have read their exact issue. "Thank you for telling us the dal arrived cold."
2. **Apologise** - say sorry sincerely, without excuses or blame.
3. **Fix** - say what you are doing about it. "We have changed how we pack hot dishes."
4. **Take it offline** - invite them to contact you or Flavrly Support for anything that needs personal details, like a refund.

### Do

- Reply promptly
- Keep it short and polite
- Use the customer's words so they know you listened
- Thank people for positive reviews too

### Do not

- Argue, blame the customer or blame the rider in public
- Share order details, phone numbers or addresses in a public reply
- Promise refunds or compensation you cannot arrange
- Offer a discount or gift for a better review, or ask a customer to change a review
- Copy and paste the same reply to everyone`
      },
      {
        kind: 'TEXT',
        title: 'Customer feedback on Flavrly',
        body: `## The Customer feedback page

Open **Feedback** in your Flavrly admin. It shows ratings and comments that customers leave on Flavrly after an order. Google reviews are on another page.

![1 low ratings only, 2 hide, 3 flag, 4 reply](/tutorials/staff-a-feedback.webp)

At the top you see summary numbers: **Avg Food**, **Avg Overall**, **Total Feedback** and **Low-Rated %**.

### Filters

- **All** or **Low-rated only (≤2)**
- **Range**: 7d, 30d or 90d
- **Status**: All, Published, Hidden or Flagged

A tag cloud shows how often customers report issues such as **Missing item**, **Wrong item**, **Cold food**, **Packaging issue** and **Food quality**. These food-related tags are highlighted because your kitchen can fix them.

### What you can do on each row

- **Reply** (the arrow) - write a public reply and press **Post reply**
- **Hide** or **Unhide** (the eye) - control whether the feedback is shown publicly
- **Flag** (the flag) - mark feedback and write the reason, for example if it is abusive or about the wrong restaurant. Flagged feedback is not shown publicly.
- **Open order** - see the full order the feedback is about

You can also select several rows and hide or unhide them together.

Use Hide and Flag only for feedback that is genuinely abusive, irrelevant or wrong. Hiding fair criticism does not fix the problem.

### Auto-publish

In **Settings**, under **Reviews**, the **Auto-publish customer reviews** switch decides whether new feedback is public at once. If it is off, new feedback stays hidden until you press **Unhide**.

### Service recovery

A low rating can open a ticket on the **Service recovery** page. Contact the customer, then set the **Status** to **Contacted** or **Resolved**. Use **Notes (internal)** for your team. **Goodwill gesture** only records what you gave. It does not send money.`
      },
      {
        kind: 'TEXT',
        title: 'Google reviews in your Flavrly admin',
        body: `## Google Reviews page

Open **Reviews** in your Flavrly admin to read and reply to your Google reviews. First connect your Google listing in **Settings**, under **Reviews**. Then press **Sync from Google** to bring reviews in.

![1 sync, 2 insights, 3 post the draft, 4 ask for a new draft, 5 save it](/tutorials/staff-a-reviews.webp)

Filter by **Rating** (1 to 5 stars) and by **Reply** status: All replies, Pending approval, Saved drafts, Posted, Failed or Skipped. **Overdue** shows reviews that have waited too long for a reply.

### Replying

How you reply depends on how your Google listing is connected:

- **Google Business Profile connected** - type in the reply box and press **Post reply**, or press **Generate draft** to get an AI-written draft first. Google may check a reply before it shows it.
- **Quick connect (Google Places)** - these reviews are read-only in Flavrly. Press **AI draft** to get a suggested reply, **Copy** it, then press **Reply on Google** and paste it into Google. Replies to these reviews are posted on Google, not in Flavrly.

AI drafts work only after you add your own key under **AI reply model** in **Settings**, under **Reviews**.

Always read and edit an AI draft before posting. Make sure it mentions the customer's real issue and sounds like your restaurant.

### Replies that Flavrly blocks

You see **This reply cannot be posted yet** if the text has a phone number, an email address, order details, an offer, or asks the guest to change the review. Remove that part and post again.

### Insights

Press **Insights** to see your average rating, how fast you reply, and the dishes and problems that guests mention.`
      },
      {
        kind: 'TEXT',
        title: 'Auto-reply and the Draft inbox',
        body: `## Let Flavrly help, but stay in control

In **Settings**, under **Reviews**, the **Auto-reply** card answers Google reviews for you. It needs a Google Business Profile connection and a saved **AI reply model**. Turn on its switch, choose two ratings and press **Save**:

- **Auto-post at or above** - reviews with this star rating or higher get a reply posted automatically
- **Draft for approval at or below** - reviews with this rating or lower get a draft that waits for you

The draft rating must be lower than the auto-post rating. Ratings in between are skipped. You can also add **Tone instructions (optional)**, such as "Warm, brief, sign off with the owner's name."

### The Draft inbox

Drafts waiting for you appear at the top of the Reviews page in the **Draft inbox**, marked **Suggested reply - edit before posting**.

- Edit the text so it fits the review
- Press **Approve & Post** to publish it
- Press **Regenerate** for a new draft, or **Save draft** to finish later

Low ratings are exactly where a careless automatic reply does the most harm. Keep low-rated reviews in draft so a person always reads them first.`
      },
      {
        kind: 'CHECKLIST',
        title: 'Weekly reviews routine',
        body: `Set aside time each week, and check low ratings daily.`,
        checklistItems: [
          'Check Feedback with Low-rated only (≤2) switched on',
          'Look at the issue tags and share the top kitchen issues with your team',
          'Reply to every low-rated feedback: acknowledge, apologise, fix, take offline',
          'Sync from Google, clear the Draft inbox and check Overdue',
          'Edit every AI draft before posting',
          'Thank customers for positive reviews',
          'Hide or flag only abusive or irrelevant feedback',
          'Work on open tickets in Service recovery',
          'Contact Flavrly Support for refunds or disputes you cannot resolve'
        ]
      }
    ],
    questions: [
      {
        prompt: 'A customer writes: "Biryani arrived cold and the raita leaked." Which reply follows good practice?',
        options: [
          '"Our rider was late, not our fault."',
          '"Thank you for telling us. We are sorry the biryani was cold and the raita leaked. We have changed how we pack hot dishes and liquids. Please contact us so we can make this right."',
          '"Everyone else liked it."',
          '"Please call me on my number and share your address here."'
        ],
        correctIndex: 1,
        explanation: 'It acknowledges, apologises, explains the fix and takes it offline without blaming anyone or sharing personal details.'
      },
      {
        prompt: 'In auto-reply settings, what happens to a review rated at or below "Draft for approval at or below"?',
        options: [
          'It is deleted',
          'A reply is posted automatically',
          'It is hidden from customers',
          'A draft reply waits in the Draft inbox for you to approve'
        ],
        correctIndex: 3,
        explanation: 'Low ratings get a draft held for approval, so a person reviews it before it is posted.'
      },
      {
        prompt: 'Your Google listing uses Quick connect (Google Places). How do you reply to a review?',
        options: [
          'Use AI draft, copy it, then press Reply on Google and paste it there',
          'Type in the Post reply box in Flavrly',
          'Reply through the Feedback page',
          'You cannot reply at all'
        ],
        correctIndex: 0,
        explanation: 'Places reviews are read-only in Flavrly, so replies are posted on Google itself.'
      },
      {
        prompt: 'On the Feedback page, when should you use Hide or Flag?',
        options: [
          'For any negative review',
          'For every review older than a week',
          'Only for feedback that is abusive, irrelevant or about the wrong restaurant',
          'To improve your average rating'
        ],
        correctIndex: 2,
        explanation: 'Hiding fair criticism does not fix the problem and loses customer trust.'
      },
      {
        prompt: 'Which Feedback filter helps you find the most serious complaints quickly?',
        options: [
          'Range: 90d only',
          'Status: Published',
          'Sort by newest',
          'Low-rated only (≤2)'
        ],
        correctIndex: 3,
        explanation: 'Low-rated only shows feedback rated 2 or below, which needs attention first.'
      }
    ]
  },

  {
    slug: 'admin-reading-reports',
    title: 'Reading your reports',
    summary:
      'Understand the dashboard and Reports pages in your Flavrly admin, download the right report, and turn the numbers into action.',
    category: 'RESTAURANT_OPS',
    audience: 'RESTAURANT_ADMIN',
    isRequired: false,
    durationMin: 10,
    order: 230,
    passMarkPct: 80,
    maxAttempts: null,
    retakeCooldownMin: 0,
    dueDays: 30,
    lessons: [
      {
        kind: 'TEXT',
        title: 'Your dashboard at a glance',
        body: `## The Dashboard

The **Dashboard** is the first page in your Flavrly admin.

![The dashboard: 1 pause or resume orders, 2 order alerts, 3 today's numbers](/tutorials/staff-a-dashboard.webp)

At the top, **Taking orders now?** shows if each branch is open. **Order alerts on this device** sends you a notification for new orders, even when the page is closed. Press **Turn on** and allow notifications.

### Today's numbers

- **Orders today** - orders placed today. Cancelled and unpaid orders are not counted.
- **Revenue today** - the total value of those orders
- **Pending** - new orders that have not been accepted yet. It says **Action required** when this is above zero, and **All caught up** when it is zero.
- **Out for delivery** - orders currently on the way to customers

Below that you will find:

- **Revenue, last 14 days** - a chart of daily sales
- **Payment mix (today)** - how customers paid today
- **Best sellers** - your top dishes since you started
- **Peak hours** - when your orders came in over the last 14 days
- **Customers** - how many customers you have, how many came back, and the average order
- **Recent menu changes** - the latest menu updates, with **View all**
- **Latest orders** - your newest orders, with **All orders**

### Act on it

- If **Pending** is not zero, check the kitchen board now. Customers are waiting.
- Use **Peak hours** to plan staff and prep before your busiest times.`
      },
      {
        kind: 'TEXT',
        title: 'The Reports page',
        body: `## Charts and lists

Open **Reports** in your Flavrly admin. It shows:

- **Sales (30 days)** - a chart of the last month
- **Best sellers** and **Least sellers** - counted over all your orders
- **Kitchen & dispatch (30 days)** - how fast food is ready and collected
- **Customer insights** - Customers, Repeat rate, AOV (average order value) and Orders / customer, over all your orders
- **Rider performance (30d)** - for each of your own riders: Done, Failed, Avg min and Rating

![Kitchen and dispatch numbers for the last 30 days](/tutorials/staff-a-reports-dispatch.webp)

### Kitchen & dispatch in plain words

- **Food-ready tap rate** - how often the kitchen pressed **Food ready**
- **Typical prep (P50 / P90)** - the prep time that half of your orders stay within, then the time that 9 out of 10 stay within
- **Food waiting for rider** - how long packed food usually waits
- **Rider wait at your counter** - how long a rider usually waits for you
- **On time vs promise** - the share of orders delivered by the promised time

If your restaurant heads a group and group report sharing is on, sales are rolled up across the group with a **By restaurant (30 days)** table.

## Downloadable reports

The date range is only for downloads. It does not change the charts.

Pick a date range: **Today**, **7 days**, **30 days**, **90 days** or **Custom** (with **From** and **To** dates). Then download any report with **Download CSV** or **Download XLSX**:

- **Daily sales** - per-day orders, net sales, tax, delivery fee and gross totals
- **Item sales** - quantity sold and revenue for each item
- **Cancelled orders** - order code, customer, reason and refunded amount
- **Payment mode** - count and total for each payment method
- **Taxes** - daily tax collected
- **Delivery fees** - daily delivery fee revenue and order counts

Some files contain customer names. Keep them safe and share them only when needed.`
      },
      {
        kind: 'TEXT',
        title: 'Turning numbers into action',
        body: `## Ask what the number is telling you

Reports are only useful if you act on them. Some practical examples:

- **Least sellers** - is the photo poor, the description unclear or the price too high? Improve it, try it in a combo, or hide it to simplify your menu and kitchen.
- **Best sellers** - make sure these are always in stock, well photographed and prepped ahead of peak hours.
- **Cancelled orders** - read the reasons. If many are about items running out, update availability faster. If they are about delays, look at your prep times.
- **Rider wait at your counter** - if riders wait long, the kitchen presses **Food ready** too early.
- **Food-ready tap rate** - if it is low, remind the kitchen to press **Food ready** for every order.
- **Repeat rate** - if few customers come back, read your feedback for the reasons, such as cold food or missing items.
- **AOV** - if it is low, consider combos or add-ons that make a natural meal.
- **Daily sales, Taxes and Payment mode** - download these for your accountant and to match against your own records.

### A simple routine

1. Daily: check **Pending** and **Orders today** on the Dashboard.
2. Weekly: look at best and least sellers and the cancelled orders report.
3. Monthly: download daily sales, taxes and payment mode for your records.

If a number looks wrong, or you have a question about payouts, contact Flavrly Support.`
      }
    ],
    questions: [
      {
        prompt: 'The Dashboard shows Pending: 3 with "Action required". What does that mean?',
        options: [
          'Three refunds are waiting',
          'Three new orders have not been accepted yet',
          'Three riders are offline',
          'Three menu items are hidden'
        ],
        correctIndex: 1,
        explanation: 'Pending counts new orders that are still waiting to be accepted.'
      },
      {
        prompt: 'Which downloadable report shows the reason for each cancellation?',
        options: [
          'Item sales',
          'Taxes',
          'Cancelled orders',
          'Delivery fees'
        ],
        correctIndex: 2,
        explanation: 'The Cancelled orders report lists order code, customer, reason and refunded amount.'
      },
      {
        prompt: 'Which dashboard section helps you plan staff for your busiest times?',
        options: [
          'Peak hours',
          'Recent menu changes',
          'Latest orders',
          'Payment mix (today)'
        ],
        correctIndex: 0,
        explanation: 'Peak hours shows when your orders come in.'
      },
      {
        prompt: 'Rider wait at your counter is high. What is the most likely cause?',
        options: [
          'Your prices are too low',
          'Customers are ordering too many combos',
          'Your photos are missing',
          'The kitchen presses Food ready before the order is packed'
        ],
        correctIndex: 3,
        explanation: 'Riders come when an order is marked ready. If the food is not packed yet, they have to wait.'
      },
      {
        prompt: 'An item keeps appearing in Least sellers. What is a sensible first step?',
        options: [
          'Raise its price',
          'Ignore it',
          'Check its photo, description and price, and consider a combo or hiding it',
          'Delete all your other items'
        ],
        correctIndex: 2,
        explanation: 'Improve how the item is presented, or simplify your menu by hiding it.'
      }
    ]
  }
];
