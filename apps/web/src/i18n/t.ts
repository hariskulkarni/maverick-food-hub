import type { Translator } from './translate';

/**
 * Set by server.ts for the server (it answers per request) and by load-client.ts in a browser that
 * shows Telugu. Absent in an English browser, so English pages load no dictionary and no matching code.
 */
export type ActiveTranslator = Pick<Translator, 'text' | 'props'>;
declare global {
  // eslint-disable-next-line no-var
  var __flavrlyI18n: ActiveTranslator | undefined;
}

/** For text that does not pass through JSX: titles, notifications, values built in code. */
export const t = (text: string): string => globalThis.__flavrlyI18n?.text(text) ?? text;
