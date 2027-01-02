/** The rider sign-in page says who gets a code before one is asked for. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({}) }));
import { LoginForm } from '@/app/rider/login/login-form';

it('offers to apply and to check an application before a code is sent', () => {
  const html = renderToStaticMarkup(createElement(LoginForm));
  expect(html).toContain('Codes go only to approved riders');
  expect(html).toContain('href="/signup/rider"');
  expect(html).toContain('Check my application');
});
