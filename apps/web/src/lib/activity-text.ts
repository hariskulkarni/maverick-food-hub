/** One plain sentence for an audit row of the restaurant's Activity page and dashboard. */
export interface ActivityEntry {
  action: string;
  entityId: string | null;
  before: any;
  after: any;
}

const PROVIDER: Record<string, string> = { RAZORPAY: 'Razorpay', RAZORPAY_TEST: 'Razorpay test', NOVARYQ: 'Novaryq' };

export function activityText({ action, entityId, before, after }: ActivityEntry, who: string): string {
  const combo = after?.name ?? before?.name ?? '';
  const n = after?.count ?? '';
  switch (action) {
    case 'menu.item.toggle': return after?.isAvailable === false ? `${who} marked a dish sold out` : `${who} put a dish back on sale`;
    case 'menu.price.change': return `${who} changed a price`;
    case 'menu.category.toggle': return after?.isActive ? `${who} switched a category on` : `${who} switched a category off`;
    case 'menu.category.schedule.update': return `${who} changed the serving hours of a category`;
    case 'menu.category.schedule.disable': return `${who} removed the serving hours of a category`;
    case 'menu.schedule.update': return `${who} changed the serving hours of a dish`;
    case 'menu.combo.create': return `${who} added the combo ${combo}`;
    case 'menu.combo.delete': return `${who} deleted the combo ${combo}`;
    case 'menu.combo.toggle':
    case 'menu.combo.update':
      if (after?.isAvailable !== undefined && before?.isAvailable !== after.isAvailable) {
        return after.isAvailable ? `${who} put the combo ${combo} on sale` : `${who} took the combo ${combo} off sale`;
      }
      return `${who} changed the combo ${combo}`;
    case 'menu.bulk_toggle': {
      const on = after?.patch?.isAvailable;
      if (on === undefined) return `${who} changed ${n} dish(es)`;
      return on ? `${who} put ${n} dish(es) on sale` : `${who} marked ${n} dish(es) sold out`;
    }
    case 'menu.bulk_add': return `${who} added ${n} dish(es)`;
    case 'menu.bulk_delete': return `${who} deleted ${n} dish(es)`;
    case 'menu.bulk_change': return after?.summary ? `${who}: ${after.summary}` : `${who} changed the menu`;
    case 'menu.template.apply': return `${who} filled the menu from a template`;
    case 'menu.cross_sell.update': return `${who} changed the cart suggestions`;
    case 'integration.connect': return `${who} connected the integration ${provider(entityId)}`;
    case 'integration.disconnect': return `${who} disconnected the integration ${provider(entityId)}`;
    case 'integration.test': return `${who} tested the integration ${provider(entityId)}`;
  }
  return action.startsWith('integration.') ? `${who} changed the POS integration` : `${who} changed the menu`;
}

/** Entity ids read `<restaurant>:RAZORPAY` or just `NOVARYQ`. */
const provider = (entityId: string | null): string => PROVIDER[entityId?.split(':').pop() ?? ''] ?? '';
