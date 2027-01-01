/** Trimmed answers, audited messages, delivery ownership on safety routes, and the retention switch. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  user: { id: 'su1', role: 'SUPER_ADMIN' } as { id: string; role: string } | null,
  queries: [] as { model: string; op: string; args: any }[],
  rows: {} as Record<string, any>,
  audit: vi.fn(async (..._a: any[]) => {}),
}));
vi.mock('@/server/db', () => {
  const model = (name: string) => new Proxy({}, {
    get: (_m, op: string) => async (args: any) => {
      h.queries.push({ model: name, op, args });
      const row = h.rows[`${name}.${op}`];
      if (row !== undefined) return typeof row === 'function' ? row(args) : row;
      if (op === 'findMany' || op === 'groupBy') return [];
      if (op === 'count') return 0;
      return op.startsWith('find') ? null : { id: 'new', createdAt: new Date(), updatedAt: new Date(), triggeredAt: new Date(), ...args?.data };
    },
  });
  const prisma: any = new Proxy({}, {
    get: (_t, name: string) => {
      if (name === '$queryRaw') return async () => [{ n: 4 }];
      if (name === '$transaction') return async (fn: any) => fn(prisma);
      return model(name);
    },
  });
  return { prisma };
});
const session = async () => (h.user ? { user: h.user } : null);
vi.mock('@/server/auth', () => ({ auth: session }));
vi.mock('@/server/rider-auth', () => ({ auth: session }));
vi.mock('@/server/audit', () => ({ audit: h.audit }));
vi.mock('@/server/log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/server/safety/sos', () => ({ runSosRound: async () => {}, SOS_RESPONSE_WAIT_MS: 1, serializeRiderSos: (a: any) => ({ id: a.id, delivery: { contactsReached: 0 } }) }));
vi.mock('@/server/safety/staff-alert', () => ({ platformOpsUsers: async () => [], pushToStaff: async () => ({ targets: 0, sent: 0 }) }));
vi.mock('@/server/rider-messaging', () => ({ messageTooLong: () => null, findOrCreateConversation: async () => ({ id: 'conv1' }), postMessage: async () => {}, serializeConversation: () => ({}) }));

const req = (body?: unknown, method = 'POST') =>
  new NextRequest('http://x/api', body === undefined ? undefined : { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const calls = (model: string, op?: string) => h.queries.filter((q) => q.model === model && (!op || q.op === op));

beforeEach(() => {
  h.user = { id: 'su1', role: 'SUPER_ADMIN' };
  h.queries.length = 0;
  h.rows = {};
  h.audit.mockClear();
});

describe('the retention switch', () => {
  const patch = async (body: unknown) => (await import('@/app/api/platform/security/route')).PATCH(req(body, 'PATCH'));
  it('is saved and audited with the counts', async () => {
    expect((await patch({ dataRetention: true })).status).toBe(200);
    expect(calls('platformFlag', 'upsert').at(-1)!.args).toMatchObject({ where: { key: 'data-retention' }, update: { value: { enabled: true }, updatedBy: 'su1' } });
    expect(h.audit).toHaveBeenCalledTimes(1);
    expect(h.audit).toHaveBeenCalledWith('platform.data_retention.update', expect.objectContaining({
      actorId: 'su1', before: { enabled: false }, after: { enabled: true, due: expect.objectContaining({ messages: 4 }) },
    }));
  });
  it('is refused to anyone but a super admin', async () => {
    h.user = { id: 'a', role: 'ADMIN_ASSIST' };
    expect((await patch({ dataRetention: true })).status).toBe(403);
    expect(calls('platformFlag', 'upsert')).toEqual([]);
  });
});

describe('answers carry only the columns the screens show', () => {
  const secretFields = ['pan', 'gstin', 'bankAccountLast4', 'legalName', 'phoneSnapshot', 'ipSnapshot', 'deviceSnapshot', 'updatedById', 'customerId', 'riderId'];
  it.each([
    ['restaurant', 'findUnique', async () => (await import('@/app/api/platform/restaurants/[id]/route')).GET(req(), { params: Promise.resolve({ id: 'r1' }) })],
    ['supportTicket', 'findMany', async () => (await import('@/app/api/platform/support/route')).GET(req())],
    ['supportTicket', 'findMany', async () => (await import('@/app/platform/support/page')).default()],
    ['signupBonusGrant', 'findMany', async () => (await import('@/app/api/platform/signup-bonus/grants/route')).GET(req())],
    ['signupBonusGrant', 'findMany', async () => (await import('@/app/platform/signup-bonus/page')).default()],
    ['signupBonusConfig', 'findUnique', async () => (await import('@/app/api/platform/signup-bonus/route')).GET()],
  ] as [string, string, () => Promise<unknown>][])('%s.%s', async (model, op, run) => {
    await run();
    const { args } = calls(model, op)[0];
    expect(args.include).toBeUndefined();
    expect(args.select).toBeDefined();
    expect(Object.keys(args.select).filter((k) => secretFields.includes(k))).toEqual([]);
  });
});

it('a platform message to a rider is audited without its text', async () => {
  h.rows['riderProfile.findUnique'] = { id: 'rp1' };
  h.rows['riderConversation.findUnique'] = { id: 'conv1' };
  const res = await (await import('@/app/api/platform/messages/route')).POST(req({ riderId: 'rp1', body: 'private words' }));
  expect(res.status).toBeLessThan(300);
  expect(h.audit).toHaveBeenCalledWith('rider.message.send', expect.objectContaining({ actorId: 'su1', entityId: 'rp1', after: { conversationId: 'conv1', length: 13 } }));
  expect(JSON.stringify(h.audit.mock.calls)).not.toContain('private words');
});

describe('a delivery id must be the rider\'s own', () => {
  beforeEach(() => {
    h.user = { id: 'u1', role: 'RIDER' };
    h.rows['riderProfile.findUnique'] = { id: 'rp1' };
    h.rows['riderAssignment.findUnique'] = ({ where }: any) => (where.id === 'mine' ? { riderId: 'rp1' } : where.id === 'theirs' ? { riderId: 'rp2' } : null);
  });
  const incident = async (assignmentId?: string) => (await import('@/app/api/rider/incidents/route')).POST(req({ type: 'ACCIDENT', description: 'x', assignmentId }));
  const share = async (assignmentId?: string) => (await import('@/app/api/rider/trip-share/route')).POST(req({ assignmentId }));
  const sos = async (assignmentId?: string) => (await import('@/app/api/rider/sos/route')).POST(req({ assignmentId }));

  it.each(['theirs', 'unknown'])('incident and trip share refuse: %s', async (id) => {
    expect((await incident(id)).status).toBe(400);
    expect((await share(id)).status).toBe(400);
    expect(calls('riderIncidentReport')).toEqual([]);
    // The running share must survive a refused request.
    expect(calls('tripShare')).toEqual([]);
  });
  it('their own id, or none, is accepted', async () => {
    for (const id of ['mine', undefined]) {
      expect((await incident(id)).status).toBe(201);
      expect((await share(id)).status).toBe(201);
      expect(calls('riderIncidentReport', 'create').at(-1)!.args.data.assignmentId).toBe(id ?? null);
      expect(calls('tripShare', 'create').at(-1)!.args.data.assignmentId).toBe(id ?? null);
    }
  });
  it('an SOS always goes out; a wrong id is left off', async () => {
    for (const [id, saved] of [['mine', 'mine'], ['theirs', null], ['unknown', null]] as const) {
      expect((await sos(id)).status).toBe(201);
      expect(calls('sosAlert', 'create').at(-1)!.args.data.assignmentId).toBe(saved);
    }
    h.rows['riderAssignment.findUnique'] = () => { throw new Error('db'); };
    expect((await sos('mine')).status).toBe(201);
  });
});

describe('a restaurant that is not live is not named in the page title', () => {
  const pages = {
    menu: () => import('@/app/(customer)/r/[slug]/page'),
    me: () => import('@/app/(customer)/r/[slug]/me/page'),
    reservations: () => import('@/app/(customer)/r/[slug]/me/reservations/page'),
    reserve: () => import('@/app/(customer)/r/[slug]/reserve/page'),
    login: () => import('@/app/(customer)/r/[slug]/login/page'),
    reviews: () => import('@/app/(customer)/r/[slug]/reviews/page'),
  };
  it.each(Object.entries(pages))('%s', async (_name, load) => {
    const { generateMetadata } = await load();
    const title = async (status: string) => {
      h.rows['restaurant.findUnique'] = { name: 'Test Kitchen', status, storefrontConfig: null };
      return JSON.stringify(await generateMetadata({ params: Promise.resolve({ slug: 's' }) }));
    };
    expect(await title('ACTIVE')).toContain('Test Kitchen');
    for (const s of ['PENDING', 'SUSPENDED', 'REJECTED']) expect(await title(s)).not.toContain('Test Kitchen');
  });
});
