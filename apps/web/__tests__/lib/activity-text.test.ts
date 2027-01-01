import { expect, it } from 'vitest';
import { activityText } from '@/lib/activity-text';

it('never shows an action code or an id', () => {
  const text = (action: string, after: unknown = null, entityId: string | null = 'cku1x2y3z') => activityText({ action, entityId, before: null, after }, 'Asha');
  for (const a of ['menu.item.toggle', 'menu.category.toggle', 'menu.schedule.update', 'menu.template.apply', 'menu.unheard_of', 'integration.novaryq.location']) {
    expect(text(a)).toMatch(/^Asha /);
    expect(text(a)).not.toMatch(/cku1|menu\.|integration\./);
  }
  expect(text('menu.bulk_add', { count: 3 })).toBe('Asha added 3 dish(es)');
  expect(text('integration.connect', null, 'r1:RAZORPAY')).toBe('Asha connected the integration Razorpay');
});
