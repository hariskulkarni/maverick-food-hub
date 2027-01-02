import { t } from '@/lib/i18n';
import { plural } from '@/lib/menu-rules';

export interface Cascaded { orderItems: number; combos: number; freebieRules: number }
/** What a deletion did besides, named only when it happened. Each sentence is translated by itself. */
export const deletedText = (what: string, c?: Cascaded) => [
  what,
  ...(c?.orderItems ? [plural(c.orderItems, 'past order kept', 'past orders kept')] : []),
  ...(c?.combos ? [plural(c.combos, 'combo switched off', 'combos switched off')] : []),
  ...(c?.freebieRules ? [plural(c.freebieRules, 'free gift rule removed', 'free gift rules removed')] : []),
].map(t).join('. ');
