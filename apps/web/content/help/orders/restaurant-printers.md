---
title: Set up your printers
summary: Save a USB, Bluetooth, network or AirPrint printer once in Admin > Printers, so kitchen tickets and bills print on it with one tap or by themselves.
audience: RESTAURANT_ADMIN
appArea: admin.printers
tags: printer, thermal, receipt, usb, bluetooth, airprint, wifi, network, star, epson, cloudprnt, kot, bill, auto print
related: kot-printing, kitchen-kot-settings, kitchen-board
language: en
---
## What it is

Save each printer of your restaurant once in **Admin > Printers**. The **KOT** and **Invoice** buttons then print on it, and kitchen tickets can print by themselves. Without a saved printer those buttons open a page to print, as before.

## Who can set up printers

- **Restaurant admins**, for the restaurants they manage.
- **Flavrly admin assistants**, for any approved restaurant.

Kitchen staff can print on the saved printers but cannot change them.

## Which kind do you have?

| Kind | Works in | Asks before each print |
| --- | --- | --- |
| Receipt printer on a USB cable | Chrome or Edge on a computer or Android | No |
| Bluetooth or serial-cable receipt printer | Chrome or Edge on a computer, recent Chrome on Android | No |
| Network receipt printer: Star with CloudPRNT, Epson with Server Direct Print | Every phone, tablet and computer | No |
| AirPrint, or any printer your device already knows | Every browser, iPhone and iPad too | Yes, in the print window |

A web page is not allowed to search your Wi-Fi for printers. That is why you choose the kind first.

## Add a printer

1. Open **Admin > Printers** on the device next to the printer and tap **Add printer**.
2. Choose the kind.
3. **USB or Bluetooth:** tap **Find printer**, choose your printer in the browser's list and tap **Connect**. The browser remembers it.
   **AirPrint or a printer this device knows:** follow the hint for your device.
4. Give it a name, choose the paper, and what it prints: kitchen tickets, bills or both.
5. Tap **Save and test**, then **Print a test**, and say whether it came out.

### Network printers

After saving, Flavrly shows an address. Copy it into the printer's own settings page: for **Star**, CloudPRNT and Server URL; for **Epson**, Web Config and Server Direct Print. The page says **Found** when the printer calls for the first time.

The address is shown only once and works like a password. If you lost it, tap **New address**; the old one stops working.

## Print tickets by themselves

Edit the printer and set **Print kitchen tickets by itself** to new or accepted orders. The kitchen screen must stay open: on any device for a network printer, on the connected device for the others. Only orders that arrive after you turn it on are printed.

## If it does not print

- A message on the screen says what is wrong. **Print another way** opens the page to print.
- **Not connected**: check power and cable, then tap **Reconnect**.
- **Connected to another device**: USB and Bluetooth printers belong to one device. Tap **Use on this device** to move it.
- **Windows** keeps a USB printer it already uses for itself. Add that printer as **AirPrint or a printer this device knows**.
- **Out of paper** or **Cover is open** on a network printer: tickets wait for up to 30 minutes and then print.
