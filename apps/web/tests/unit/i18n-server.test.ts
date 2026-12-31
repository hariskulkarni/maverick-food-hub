/**
 * The server reads the language from the request store that Next keeps for cookies(). It is not a public API:
 * when this test fails after a Next update, pages come in English until src/i18n/server.ts follows the change.
 */
import 'next/dist/server/node-environment-baseline';
import { createRequestStoreForAPI } from 'next/dist/server/async-storage/request-store';
import { workUnitAsyncStorage } from 'next/dist/server/app-render/work-unit-async-storage.external';
import { afterAll, expect, it } from 'vitest';
import '@/i18n/server';
import { t } from '@/i18n/t';

const inRequest = (pathname: string, cookie: string) =>
  // Next's own function builds the store, so a changed shape shows here.
  workUnitAsyncStorage.run(createRequestStoreForAPI({ headers: new Headers({ cookie }) } as never, { pathname, search: '' } as never, {} as never, undefined, undefined as never), () => t('Save'));

afterAll(() => {
  globalThis.__flavrlyI18n = undefined;
});

it('answers each request in its own language', () => {
  expect(inRequest('/orders', 'flavrly_lang=te')).toMatch(/[\u0c00-\u0c7f]/);
  expect(inRequest('/orders', 'flavrly_lang=en')).toBe('Save');
  expect(inRequest('/orders', '')).toBe('Save');
});

it('stays English in an API, outside a request and in a shared cache', () => {
  expect(inRequest('/api/orders', 'flavrly_lang=te')).toBe('Save');
  expect(t('Save')).toBe('Save');
  expect(workUnitAsyncStorage.run({ type: 'unstable-cache' } as never, () => t('Save'))).toBe('Save');
});
