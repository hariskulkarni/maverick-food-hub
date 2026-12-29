/** Rider routes that reach other people, paid providers or evidence: input and state limits. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ contacts: 0, created: 0, puts: 0, limited: false, assignmentStatus: 'PICKED_UP', legacyScore: undefined as unknown, verified: 0 }));

vi.mock('@/server/rider-auth', () => ({ auth: async () => ({ user: { id: 'u1', role: 'RIDER' } }) }));
vi.mock('@/server/http/rate-limit', () => ({
  rateLimit: async () => (m.limited ? { ok: false, response: new Response('Too many', { status: 429 }) } : { ok: true }),
}));
vi.mock('@/server/storage', () => ({ storage: () => ({ put: async () => { m.puts++; return { url: '/uploads/x.jpg' }; } }) }));
vi.mock('@/server/training/learner-auth', () => ({ riderLearner: async () => ({ learner: { id: 'u1' }, lang: 'en' }), actionResponse: (r: unknown) => Response.json(r) }));
vi.mock('@/server/training/service', () => ({ getLearnerModule: vi.fn(), legacyComplete: async (_l: unknown, _id: string, score: unknown) => { m.legacyScore = score; return {}; } }));
vi.mock('@/server/kyc', () => ({ decryptDocNumber: () => 'X', liveVerifyAndPersist: async () => { m.verified++; }, toPublicDoc: (d: unknown) => d }));
vi.mock('@/server/db', () => {
  const contact = { id: 'c1', riderId: 'rp1', name: 'A', phone: '1', relation: null, isPrimary: false, createdAt: new Date() };
  const riderEmergencyContact = {
    count: async () => m.contacts,
    findUnique: async () => contact,
    create: async () => { m.created++; return contact; },
    update: async () => { m.created++; return contact; },
  };
  const prisma: any = {
    riderProfile: { findUnique: async () => ({ id: 'rp1', user: { name: 'T' } }) },
    riderEmergencyContact,
    riderAssignment: { findUnique: async () => ({ id: 'a1', riderId: 'rp1', orderId: 'o1', status: m.assignmentStatus }), update: async () => ({}) },
    riderKycDocument: { findUnique: async () => ({ id: 'k1', riderId: 'rp1', type: 'PAN_CARD', status: 'PENDING' }) },
    $transaction: async (fn: any) => fn({ riderEmergencyContact }),
  };
  return { prisma };
});

import { POST as addContact } from '@/app/api/rider/emergency-contacts/route';
import { PATCH as editContact } from '@/app/api/rider/emergency-contacts/[id]/route';
import { POST as photo } from '@/app/api/rider/assignments/[id]/photo/route';
import { POST as complete } from '@/app/api/rider/training/[id]/route';
import { POST as reverify } from '@/app/api/rider/kyc/[id]/reverify/route';

const id = { params: Promise.resolve({ id: 'x1' }) };
const json = (b: unknown) => ({ json: async () => b }) as any;
const file = (type: string) => {
  const fd = new FormData();
  fd.append('photo', new Blob(['x'], { type }), 'p.jpg');
  return { formData: async () => fd } as any;
};

beforeEach(() => Object.assign(m, { contacts: 0, created: 0, puts: 0, limited: false, assignmentStatus: 'PICKED_UP', legacyScore: undefined, verified: 0 }));

describe('emergency contacts', () => {
  it('saves a phone number, refuses other text and a sixth contact', async () => {
    expect((await addContact(json({ name: 'A', phone: '+91 00000 00000' }))).status).toBe(201);
    expect((await addContact(json({ name: 'A', phone: 'call me' }))).status).toBe(400);
    expect((await editContact(json({ phone: 'call me' }), id))!.status).toBe(400);
    m.contacts = 5;
    expect((await addContact(json({ name: 'A', phone: '+91 00000 00000' }))).status).toBe(409);
    expect(m.created).toBe(1);
  });
});

describe('proof-of-delivery photo', () => {
  it('takes an image during the delivery, nothing else and nothing afterwards', async () => {
    expect((await photo(file('image/jpeg'), id)).status).toBe(200);
    expect((await photo(file('text/html'), id)).status).toBe(415);
    m.assignmentStatus = 'DELIVERED';
    expect((await photo(file('image/jpeg'), id)).status).toBe(409);
    expect(m.puts).toBe(1);
  });
});

it('a training score claimed by the app is not used', async () => {
  await complete(json({ quizScore: 100 }), id);
  expect(m.legacyScore).toBeNull();
});

it('a rate-limited re-verification never reaches the provider', async () => {
  m.limited = true;
  expect((await reverify({} as any, id)).status).toBe(429);
  expect(m.verified).toBe(0);
});
