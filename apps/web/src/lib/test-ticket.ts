import { kitchenSettingsOf } from './kitchen-settings';
import { renderKotHtml } from './kot-ticket';
import type { PrinterRow } from './printers';

/** What "Print a test" prints: a kitchen ticket with the things that go wrong first, such as the ₹ sign and long lines. */
export const testTicketHtml = (p: Pick<PrinterRow, 'name' | 'paper'>, print: boolean) => renderKotHtml({
  code: 'TEST', status: 'ACCEPTED', placedAt: new Date(), restaurantName: p.name, branchName: 'Test ticket, not an order', fulfillmentType: 'DINE_IN',
  customerNotes: 'If you can read this and both edges are complete, the printer is ready.',
  items: [
    { name: 'Chicken Biryani', quantity: 1, selectedVariantName: 'Full', modifiersSummary: 'Extra raita, No onion', notes: 'Nut allergy' },
    { name: 'पनीर टिक्का ₹', quantity: 2 },
  ],
}, { ...kitchenSettingsOf(null).ticket, paper: p.paper, copies: 1 }, { print });
