import { beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

const h = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: h.error } }));
import { reportApiError } from '@/lib/api-error';
import { parseOrJsonError } from '@/server/zod-helpers';

beforeEach(() => vi.clearAllMocks());
const refused = (schema: z.ZodTypeAny) => parseOrJsonError(schema, { name: '' }) as Response;

it('a sentence we wrote stands alone; other messages name the field', async () => {
  expect((await refused(z.object({ name: z.string().min(2, 'Please enter your name.') })).json()).error).toBe('Please enter your name.');
  expect((await refused(z.object({ name: z.string().min(2) })).json()).error).toMatch(/^name: /);
});

it('the reason is said once', async () => {
  await reportApiError(refused(z.object({ name: z.string().min(2, 'Please enter your name.') })), 'Application not sent');
  expect(h.error).toHaveBeenCalledWith('Application not sent', { description: 'Please enter your name.', action: undefined });
});

it('an ended session sends staff pages to the staff sign-in and customers to their own', async () => {
  const assign = vi.fn();
  const go = async (pathname: string) => {
    vi.stubGlobal('window', { location: { pathname, assign } });
    await reportApiError(Response.json({ code: 'auth/unauthenticated' }, { status: 401 }), 'x');
    h.error.mock.lastCall![1].action.onClick();
    return assign.mock.lastCall![0];
  };
  expect(await go('/admin/menu')).toBe('/login?next=%2Fadmin%2Fmenu&mode=admin');
  expect(await go('/orders')).toBe('/login?next=%2Forders');
  vi.unstubAllGlobals();
});
