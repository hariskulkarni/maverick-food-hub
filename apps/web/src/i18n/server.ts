/**
 * Loaded once by instrumentation.ts. JSX and t() are synchronous, so the language of the current request
 * comes from the store Next itself keeps for it (the one behind cookies()). Outside a request, during a
 * static render and inside a shared cache there is no such store: the text stays English and no
 * reader's language can end up in a cached copy.
 */
import { workUnitAsyncStorage } from 'next/dist/server/app-render/work-unit-async-storage.external';
import { LOCALE_COOKIE, areaOf, asLocale, type Area } from './locale';
import { Translator } from './translate';
import shared from './te/shared.json';
import server from './te/server.json';
import customer from './te/customer.json';
import staff from './te/staff.json';
import admin from './te/admin.json';
import platform from './te/platform.json';
import riderWeb from './te/rider-web.json';

const own: Record<Area, Record<string, string>[]> = { customer: [customer], admin: [staff, admin], platform: [staff, platform], 'rider-web': [riderWeb] };
const byArea = new Map<Area, Translator>();
/** The same dictionaries as the browser has on that page: anything else would not hydrate. */
function translatorFor(area: Area): Translator {
  let t = byArea.get(area);
  if (!t) byArea.set(area, (t = new Translator(shared, server, ...own[area])));
  return t;
}

const perRequest = new WeakMap<object, Translator | null>();
function current(): Translator | null {
  // `?.`: this store is Next's own. If an update renames it, the server answers in English (and a test fails).
  const store = workUnitAsyncStorage?.getStore?.();
  if (store?.type !== 'request') return null;
  let t = perRequest.get(store);
  if (t === undefined) {
    // An API may build a bill or a message: those are English.
    const shown = !store.url?.pathname.startsWith('/api/') && asLocale(store.cookies?.get(LOCALE_COOKIE)?.value) === 'te';
    t = shown ? translatorFor(areaOf(store.url?.pathname ?? '/')) : null;
    perRequest.set(store, t);
  }
  return t;
}

globalThis.__flavrlyI18n = {
  text: (s) => current()?.text(s) ?? s,
  props: (type, props) => current()?.props(type, props) ?? props,
};
