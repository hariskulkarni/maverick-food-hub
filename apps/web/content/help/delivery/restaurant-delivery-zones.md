---
title: Set up delivery zones and fees
summary: Draw delivery areas as a polygon, a circle or a list of pincodes, and set fees by order value and distance, minimum order and ETA per zone.
audience: RESTAURANT_ADMIN
appArea: admin.delivery-zones
tags: delivery zones, import, export, kml, geojson, google my maps, check address, delivery fee, pincode, radius, polygon, minimum order, eta
related: restaurant-delivery-packing-charges, restaurant-branch-settings, restaurant-dedicated-riders, restaurant-live-tracking
language: en
---
## What it is

**Admin > Delivery Zones** decides where each branch delivers and what it charges. Once a branch has at least one active zone, zone rules replace the branch's simple base-plus-per-km fee.

## Create a zone

1. Open **Delivery Zones** and pick the **Branch**.
2. Tap **Add zone** and enter a **Zone name**.
3. Choose a **Zone type** and set the area (see below).
4. Set the options and fee rules, then tap **Create zone**.

![Drawing a circle zone on the map](/tutorials/help-zone-area.webp)

Zone types:

- **Polygon (draw on map)** – tap **Draw polygon**, click each corner, then click the first point to close. Drag the handles to adjust.
- **Circle (radius)** – tap **Draw circle**, click the centre and drag out the radius.
- **Pincodes** – type pincodes and tap **Add**.

## Check whether an address is inside a zone

While you add or edit a polygon or circle zone, use **Check an address** above the map. Paste an address, a map link or coordinates. The map moves there, marks the place, and lists every zone of the branch with **Inside** or **Outside**. This does not change the zone.

A pincode zone shows **PIN code not known** when the place you searched has no PIN code.

## Export and import areas

**Export areas** saves the polygon and circle zones of the chosen branch as a GeoJSON file, for a backup or for another branch. Pincode zones and fees are not in the file.

To bring areas in from a file:

1. Draw the areas as closed shapes, for example in Google My Maps, and export the map as **KML**, not KMZ. GeoJSON files work too.
2. Pick the **Branch**, tap **Import areas** and choose the file.
3. Check the map. Orange shapes come from the file, grey dashed ones are the zones you have now. **Left out** lists anything that cannot be used, and why.
4. Untick what you do not want, then tap **Import**.

Imported zones start switched off, with the branch's base delivery fee. Open each one, check the fees, then turn on **Active**.

A file can be up to 1 MB with 50 areas, and each area can have up to 2,000 corners. Areas must be inside India, without holes and without edges that cross each other.

## Zone options

- **Priority (lower wins)** – when zones overlap, the lowest number is used.
- **Min order (₹)** – leave empty for none. If the branch also has a minimum, the higher one applies.
- **ETA override (min)** – leave empty for automatic (20 minutes plus 4 minutes per km).
- **Active** and **Default zone (fallback)** – the default zone is used for addresses outside every other zone.

## Fee rules

![Fee brackets and distance tiers of a zone](/tutorials/help-zone-fees.webp)

- **Fee brackets** charge by cart subtotal. Add rows of **Subtotal from (₹)** and **Charge (₹, 0 = free)**. The highest matching "from" amount applies. Turn on **Unavailable** for a bracket to refuse delivery in that range.
- **Distance tiers** add a charge by distance from the branch: **Up to (km)** and **Charge (₹)**.

## Good to know

- **New zones always get a starting bracket.** If you create a zone without adding any fee brackets, Flavrly adds one for you: from ₹0, charging the branch's base delivery fee. You can edit it afterwards.
- **A zone must keep at least one bracket.** When you edit a zone, removing every bracket is refused with "Add at least one fee bracket. A zone without fee brackets refuses every delivery." and the save button stays disabled until you add one.
- Keep a bracket that starts at ₹0. A subtotal below your lowest "from" amount has no matching bracket, so delivery is refused for that order.
- If zones exist and an address is outside all of them with no default zone, customers see that the address is outside your delivery area.
- Addresses without map coordinates can only match a pincode zone or the default zone.
- The delivery fee shown at checkout is the same one charged on the order.
