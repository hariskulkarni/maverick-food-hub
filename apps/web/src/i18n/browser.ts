/** Telugu in the browser. Loaded only when the page is in Telugu, before React takes the page over. */
import { toast } from 'sonner';
import { Translator } from './translate';
import type { Area } from './locale';

type Dictionary = { default: Record<string, string> };
const staff = () => import('./te/staff.json');
const areas: Record<Area, () => Promise<Dictionary>[]> = {
  customer: () => [import('./te/customer.json')],
  admin: () => [staff(), import('./te/admin.json')],
  platform: () => [staff(), import('./te/platform.json')],
  'rider-web': () => [import('./te/rider-web.json')],
};

const translator = new Translator();
const say = <T>(v: T): T => (typeof v === 'string' ? (translator.text(v) as T) : v);

/** Pop-ups are drawn by the browser and by sonner, not by our JSX: translate what they are given. */
function wrapPopups() {
  type Options = { description?: unknown; action?: { label?: unknown } } | undefined;
  type Show = (message: unknown, options?: Options) => string | number;
  const methods = toast as unknown as Record<string, Show>;
  for (const name of ['success', 'error', 'info', 'warning', 'message', 'loading']) {
    const show = methods[name]!;
    methods[name] = (message, o) =>
      show(say(message), o && { ...o, description: say(o.description), ...(o.action?.label ? { action: { ...o.action, label: say(o.action.label) } } : {}) });
  }
  const { alert, confirm, prompt } = window;
  window.alert = (m) => alert.call(window, say(m));
  window.confirm = (m) => confirm.call(window, say(m));
  window.prompt = (m, value) => prompt.call(window, say(m), value);
}

/** Next writes page titles itself ("Orders · Flavrly"). */
function watchTitle() {
  const apply = () => {
    const title = document.title.split(' · ').map(say).join(' · ');
    if (title !== document.title) document.title = title;
  };
  apply();
  new MutationObserver(apply).observe(document.head, { childList: true, subtree: true, characterData: true });
}

let started: Promise<void> | undefined;
export async function loadArea(area: Area): Promise<void> {
  started ??= Promise.all([import('./te/shared.json'), import('./te/server.json')]).then((common) => {
    for (const d of common as Dictionary[]) translator.add(d.default);
    globalThis.__flavrlyI18n = translator;
    wrapPopups();
    watchTitle();
  });
  const [own] = await Promise.all([Promise.all(areas[area]()), started]);
  for (const d of own) translator.add(d.default);
}
