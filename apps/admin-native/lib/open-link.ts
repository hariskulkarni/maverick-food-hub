/**
 * Opens a screen from outside: a tapped notification, or a flavrlyadmin:// link. Call `openLink` with the path of the
 * staff website ("/admin/orders/123", "/platform/approvals"). It waits until somebody is signed in and the app is unlocked.
 */
import { createStore } from './store';

export { screenFor } from './screen-for';

const waiting = createStore<string | null>(null);
export const openLink = (link: string) => waiting.set(link);
export const useWaitingLink = waiting.useValue;
export const clearLink = () => waiting.set(null);
