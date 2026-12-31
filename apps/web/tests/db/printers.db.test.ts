/** Saved printers on real Postgres: who may set them up, who may print, and the two languages network printers speak. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ session: null as null | { user: { id: string; role: string } } }));
vi.mock('@/server/auth', () => ({ auth: async () => h.session }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));

import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { GET as list, POST as create } from '@/app/api/admin/printers/route';
import { GET as available } from '@/app/api/admin/printers/available/route';
import { DELETE as remove, PATCH as edit } from '@/app/api/admin/printers/[id]/route';
import { POST as newAddress } from '@/app/api/admin/printers/[id]/address/route';
import { POST as addJob } from '@/app/api/admin/printers/[id]/jobs/route';
import { POST as result } from '@/app/api/admin/printers/[id]/result/route';
import { DELETE as starDone, GET as starFetch, POST as call } from '@/app/api/print/[token]/route';
import { prisma, uid } from './fixtures';

const as = (id: string, role: string) => { h.session = { user: { id, role } }; };
const user = (role: 'ADMIN' | 'KITCHEN' | 'ADMIN_ASSIST' | 'SUPER_ADMIN') => prisma.user.create({ data: { role, email: `pr-${uid()}@test.invalid` } });
async function makeShop() {
  const id = uid();
  const [owner, cook] = await Promise.all([user('ADMIN'), user('KITCHEN')]);
  const r = await prisma.restaurant.create({ data: { slug: `pr-${id}`, name: `Spice ${id}`, status: 'ACTIVE', ownerUserId: owner.id, members: { create: [{ userId: owner.id, role: 'ADMIN' }, { userId: cook.id, role: 'KITCHEN' }] } } });
  const b = await prisma.branch.create({ data: { restaurantId: r.id, name: 'Main', slug: `prb-${id}`, line1: 'x', city: 'Pune', postalCode: '411001', taxRatePct: 0, packagingFee: 0, baseDeliveryFee: 0, perKmDeliveryFee: 0, latitude: 12.9, longitude: 77.6 } });
  return { id: r.id, branchId: b.id, owner: owner.id, cook: cook.id };
}
type Shop = Awaited<ReturnType<typeof makeShop>>;
const url = 'http://localhost/x';
const send = (body: unknown, method = 'POST') => new NextRequest(url, { method, body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const printerBody = (s: Shop, o: Record<string, unknown> = {}) => ({
  restaurantId: s.id, branchId: s.branchId, kind: 'USB', name: 'Kitchen', paper: '80', kitchen: true, bill: false, kitchenDefault: true, billDefault: false,
  copies: 1, autoPrint: 'off', deviceId: 'device-0001', deviceName: 'Chrome on Mac', hardware: { vendorId: 1208, productId: 514 }, ...o,
});
const network = { kind: 'NETWORK', deviceId: null, deviceName: null, hardware: null };
const add = async (s: Shop, o?: Record<string, unknown>) => (await create(send(printerBody(s, o)))).json();
// 80 mm, 8 rows, first dot black.
const bits = Buffer.alloc(72 * 8); bits[0] = 0x80;
const job = (o: Record<string, unknown> = {}) => ({ title: 'Ticket A1', width: 576, height: 8, bits: bits.toString('base64'), ...o });

let s: Shop;
beforeEach(async () => { h.session = null; s = await makeShop(); });

describe('who may do what', () => {
  it('lets the restaurant admin and an admin assistant set up printers, and nobody else', async () => {
    expect((await create(send(printerBody(s)))).status).toBe(401);
    as(s.owner, 'ADMIN');
    expect((await create(send(printerBody(s)))).status).toBe(201);
    const assistant = await user('ADMIN_ASSIST');
    as(assistant.id, 'ADMIN_ASSIST');
    expect((await create(send(printerBody(s, { name: 'Bar' })))).status).toBe(201);
    expect((await create(send(printerBody(s, { restaurantId: undefined })))).ok).toBe(false);
    for (const [id, role] of [[s.cook, 'KITCHEN'], [(await user('SUPER_ADMIN')).id, 'SUPER_ADMIN']] as const) {
      as(id, role);
      expect((await create(send(printerBody(s)))).status, role).toBe(403);
      expect((await list(new NextRequest(`${url}?restaurantId=${s.id}`))).status, role).toBe(403);
    }
    expect(await prisma.printer.count({ where: { branchId: s.branchId } })).toBe(2);
  });

  it('lets kitchen staff print, not change', async () => {
    as(s.owner, 'ADMIN');
    const { printer } = await add(s, network);
    as(s.cook, 'KITCHEN');
    expect((await (await available()).json()).printers.map((p: { id: string }) => p.id)).toEqual([printer.id]);
    expect((await addJob(send(job()), at(printer.id))).status).toBe(200);
    expect((await edit(send({ name: 'Mine' }, 'PATCH'), at(printer.id))).status).toBe(403);
    expect((await newAddress(send({}), at(printer.id))).status).toBe(403);
    expect((await remove(send({}, 'DELETE'), at(printer.id))).status).toBe(403);
    await result(send({ ok: true, test: true }), at(printer.id));
    expect((await prisma.printer.findUniqueOrThrow({ where: { id: printer.id } })).lastTestAt).toBeNull();
  });

  it('hides printers from another restaurant completely', async () => {
    as(s.owner, 'ADMIN');
    const { printer } = await add(s, network);
    const other = await makeShop();
    for (const [id, role] of [[other.owner, 'ADMIN'], [other.cook, 'KITCHEN']] as const) {
      as(id, role);
      expect((await (await available()).json()).printers).toEqual([]);
      for (const r of [edit(send({ name: 'x' }, 'PATCH'), at(printer.id)), remove(send({}, 'DELETE'), at(printer.id)), newAddress(send({}), at(printer.id)), addJob(send(job()), at(printer.id)), result(send({ ok: true }), at(printer.id))]) {
        expect((await r).status, role).toBe(404);
      }
    }
    as(other.owner, 'ADMIN');
    expect((await create(send(printerBody(s, { restaurantId: other.id })))).status).toBe(404); // own restaurant, somebody else's branch
    expect(await prisma.printer.count({ where: { branchId: s.branchId } })).toBe(1);
  });
});

describe('saving', () => {
  it('keeps one first choice per purpose and refuses a printer that cannot work', async () => {
    as(s.owner, 'ADMIN');
    const a = await add(s);
    const b = await add(s, { name: 'Bar', bill: true, billDefault: true });
    const row = (id: string) => prisma.printer.findUniqueOrThrow({ where: { id } });
    expect([(await row(a.printer.id)).kitchenDefault, (await row(b.printer.id)).kitchenDefault]).toEqual([false, true]);
    await edit(send({ kitchen: false }, 'PATCH'), at(b.printer.id));
    expect(await row(b.printer.id)).toMatchObject({ kitchen: false, kitchenDefault: false, billDefault: true });
    for (const bad of [{ kitchen: false }, { paper: 'A4' }, { deviceId: null }, { copies: 4 }, { name: ' ' }]) {
      expect((await create(send(printerBody(s, bad)))).status, JSON.stringify(bad)).toBe(400);
    }
  });

  it('starts automatic printing from the moment it is turned on', async () => {
    as(s.owner, 'ADMIN');
    const { printer } = await add(s);
    expect(printer.autoSince).toBeNull();
    const on = (await (await edit(send({ autoPrint: 'accept' }, 'PATCH'), at(printer.id))).json()).printer.autoSince;
    expect(Date.now() - Date.parse(on)).toBeLessThan(60_000);
    expect((await (await edit(send({ name: 'Hot kitchen' }, 'PATCH'), at(printer.id))).json()).printer.autoSince).toBe(on);
  });
});

describe('network printers', () => {
  const to = (token: string) => ({ params: Promise.resolve({ token }) });
  const star = (o: Record<string, unknown> = {}) => send({ status: '29 6 0 0 0 0 0 0 0 ', printerMAC: '00:11:62:12:34:56', statusCode: '200%20OK', ...o });
  const epson = (o: Record<string, string>) => new NextRequest(url, { method: 'POST', body: new URLSearchParams(o).toString() });
  const status = async (printerId: string) => (await prisma.printJob.findMany({ where: { printerId }, orderBy: { createdAt: 'asc' } })).map((j) => j.status);

  it('never shows or stores the secret, and a new address ends the old one', async () => {
    as(s.owner, 'ADMIN');
    const { printer, token } = await add(s, network);
    expect(token).toHaveLength(32);
    const seen = JSON.stringify([printer, await (await list(new NextRequest(`${url}?restaurantId=${s.id}`))).json(), await prisma.printer.findUnique({ where: { id: printer.id } }), await prisma.auditLog.findMany({ where: { entityId: printer.id } })]);
    expect(seen).not.toContain(token);
    expect(JSON.stringify(printer)).not.toContain('tokenHash');
    const next = (await (await newAddress(send({}), at(printer.id))).json()).token;
    expect((await call(star(), to(token))).status).toBe(404);
    expect((await call(star(), to(next))).status).toBe(200);
  });

  it('Star: asks, fetches a picture, confirms', async () => {
    as(s.owner, 'ADMIN');
    const { printer, token } = await add(s, network);
    expect(await (await call(star(), to(token))).json()).toEqual({ jobReady: false });
    expect(await prisma.printer.findUnique({ where: { id: printer.id } })).toMatchObject({ hardware: { maker: 'Star', address: '00:11:62:12:34:56' }, lastProblem: null });

    expect(await (await addJob(send(job({ autoOrder: 'o1#0' })), at(printer.id))).json()).toEqual({ added: true, answering: true });
    expect((await (await addJob(send(job({ autoOrder: 'o1#0' })), at(printer.id))).json()).added).toBe(false); // the second screen
    const ready = await (await call(star(), to(token))).json();
    expect(ready).toMatchObject({ jobReady: true, mediaTypes: ['image/png'] });
    const png = await starFetch(new NextRequest(`${url}?type=image/png&token=${ready.jobToken}`), to(token));
    const { data, info } = await sharp(Buffer.from(await png.arrayBuffer())).greyscale().raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height, data[0], data[1]]).toEqual([576, 8, 0, 255]);
    expect((await starFetch(new NextRequest(`${url}?type=text/plain`), to(token))).status).toBe(415);
    await starDone(new NextRequest(`${url}?code=410%20Out%20of%20paper&token=${ready.jobToken}`, { method: 'DELETE' }), to(token));
    expect(await status(printer.id)).toEqual(['WAITING']); // paper ran out in the middle: kept
    expect(await (await call(star({ statusCode: '410' }), to(token))).json()).toEqual({ jobReady: false });
    expect((await (await call(star(), to(token))).json()).jobToken).toBe(ready.jobToken);
    await starFetch(new NextRequest(`${url}?type=image/png&token=${ready.jobToken}`), to(token));
    await starDone(new NextRequest(`${url}?code=200%20OK&token=${ready.jobToken}`, { method: 'DELETE' }), to(token));
    expect(await status(printer.id)).toEqual(['DONE']);
    expect((await prisma.printJob.findFirst({ where: { printerId: printer.id } }))!.bits).toBeNull();

    await call(star({ statusCode: '410%20Out%20of%20paper' }), to(token));
    expect((await prisma.printer.findUniqueOrThrow({ where: { id: printer.id } })).lastProblem).toBe('Out of paper');
  });

  it('Epson: gets the ticket once, keeps it while out of paper, and closes it when printed', async () => {
    as(s.owner, 'ADMIN');
    const { printer, token } = await add(s, network);
    const ask = async () => (await call(epson({ ConnectionType: 'GetRequest', ID: '' }), to(token))).text();
    const answer = (id: string, attrs: string) => call(epson({ ConnectionType: 'SetResponse', ID: '', ResponseFile: `<PrintResponseInfo Version="2.00"><ePOSPrint><Parameter><devid>local_printer</devid><printjobid>${id}</printjobid></Parameter><PrintResponse><response ${attrs}/></PrintResponse></ePOSPrint></PrintResponseInfo>` }), to(token));
    expect(await ask()).toBe('');
    await addJob(send(job()), at(printer.id));
    const xml = await ask();
    expect(xml).toContain(`<image width="576" height="8" color="color_1" mode="mono">${bits.toString('base64')}</image>`);
    const id = xml.match(/<printjobid>(.*?)</)![1]!;
    expect(await ask()).toBe(''); // still printing: not a second time
    await answer(id, 'success="false" code="EPTR_REC_EMPTY"');
    expect((await prisma.printer.findUniqueOrThrow({ where: { id: printer.id } })).lastProblem).toBe('Out of paper');
    expect(await ask()).toContain(id);
    await answer(id, 'success="true" code=""');
    expect(await status(printer.id)).toEqual(['DONE']);
    expect((await prisma.printer.findUniqueOrThrow({ where: { id: printer.id } })).lastProblem).toBeNull();
  });

  it('cannot touch the ticket of another printer, and gives up on old tickets', async () => {
    as(s.owner, 'ADMIN');
    const [a, b] = [await add(s, network), await add(s, { ...network, name: 'Bar' })];
    await addJob(send(job()), at(a.printer.id));
    const { id } = (await prisma.printJob.findFirst({ where: { printerId: a.printer.id } }))!;
    expect((await starFetch(new NextRequest(`${url}?token=${id}`), to(b.token))).status).toBe(404);
    await starDone(new NextRequest(`${url}?code=200&token=${id}`, { method: 'DELETE' }), to(b.token));
    expect(await status(a.printer.id)).toEqual(['WAITING']);
    await prisma.printJob.update({ where: { id }, data: { createdAt: new Date(Date.now() - 31 * 60_000) } });
    expect(await (await call(star(), to(a.token))).json()).toEqual({ jobReady: false });
    expect(await status(a.printer.id)).toEqual(['FAILED']);
    await prisma.printJob.update({ where: { id }, data: { createdAt: new Date(Date.now() - 49 * 3_600_000) } });
    await addJob(send(job()), at(b.printer.id)); // work on any printer clears out old tickets
    expect(await prisma.printJob.count({ where: { id } })).toBe(0);
    expect((await addJob(send(job({ height: 9 })), at(a.printer.id))).status).toBe(400); // incomplete picture
  });

  it('has row security on both tables', async () => {
    const rows = await prisma.$queryRaw<{ on: boolean }[]>`SELECT relrowsecurity AS on FROM pg_class WHERE relname IN ('Printer', 'PrintJob')`;
    expect(rows).toEqual([{ on: true }, { on: true }]);
  });
});
