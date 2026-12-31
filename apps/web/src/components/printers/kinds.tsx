import { Bluetooth, Printer, Usb, Wifi, type LucideIcon } from 'lucide-react';
import { canUse, thisDeviceName, thisSystem, type System } from '@/lib/printer-client';
import type { PrinterKind } from '@/lib/printers';

export const KIND: Record<PrinterKind, { icon: LucideIcon; title: string; short: string; what: string }> = {
  USB: { icon: Usb, title: 'Receipt printer on a USB cable', short: 'USB', what: 'Plugged into this device. Prints without asking.' },
  SERIAL: { icon: Bluetooth, title: 'Bluetooth or serial-cable receipt printer', short: 'Bluetooth or serial', what: 'Already paired with this device, or on a serial cable. Prints without asking.' },
  NETWORK: { icon: Wifi, title: 'Network receipt printer (Star or Epson)', short: 'Network', what: 'On Wi-Fi or a network cable, with Star CloudPRNT or Epson Server Direct Print. Every phone, tablet and computer can print on it.' },
  SYSTEM: { icon: Printer, title: 'AirPrint or a printer this device knows', short: 'Print window', what: 'Works on every device, iPhone and iPad too. You choose the printer in the print window each time.' },
};

/** Why this device cannot use a kind, and what to do instead; null when it can. */
export function cannot(kind: PrinterKind): string | null {
  if (canUse(kind)) return null;
  const sys = thisSystem();
  const here = `${thisDeviceName()} cannot do this.`;
  if (sys === 'iPhone or iPad') return `${here} Use AirPrint or a network printer, or add it on a computer or Android tablet with Chrome.`;
  if (sys === 'Android' && kind === 'SERIAL') return `${here} Update Chrome, or use a USB cable or a network printer.`;
  return `${here} Open this page in Chrome or Edge.`;
}

const ADD_FIRST: Record<System, string> = {
  'iPhone or iPad': 'Turn the printer on and connect it to the same Wi-Fi. AirPrint printers then appear by themselves in the print window.',
  Android: 'Turn the printer on and connect it to the same Wi-Fi. Check that a print service is on in Android settings, under Connected devices, Printing.',
  Windows: 'Add the printer in Windows first: Settings, Bluetooth & devices, Printers & scanners.',
  Mac: 'Add the printer on the Mac first: System Settings, Printers & Scanners. AirPrint printers on the same Wi-Fi are listed there.',
  Chromebook: 'Add the printer first: Settings, Device, Print, Printers.',
  Linux: 'Add the printer in the system settings first, under Printers.',
};
export const addFirst = () => ADD_FIRST[thisSystem()];

/** What to look at when a test did not come out. */
export const HELP: Record<PrinterKind, string[]> = {
  USB: [
    'The printer is on, has paper and its cover is closed.',
    'The cable is firmly in, not through a loose hub.',
    'On Windows, a printer that Windows already uses must be added as “AirPrint or a printer this device knows”.',
    'Strange letters instead of a ticket: the printer does not understand ESC/POS. Add it as “AirPrint or a printer this device knows”.',
  ],
  SERIAL: [
    'The printer is on, has paper and is close to this device.',
    'Bluetooth: it is paired in the device settings, and no phone is connected to it.',
    'Serial cable: the speed is the one on the printer’s self-test page.',
  ],
  NETWORK: [
    'The printer is on, has paper and its cover is closed.',
    'It is on the internet: other devices on the same network open web pages.',
    'The address in the printer is exactly the one shown here.',
  ],
  SYSTEM: [
    'The right printer was chosen in the print window.',
    'The paper size in the print window is the size of your roll or sheet.',
    'Turn off “Headers and footers” in the print window and set margins to none.',
  ],
};
