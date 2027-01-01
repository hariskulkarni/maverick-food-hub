/** Saved printers of a branch, and the queue a network printer fetches its tickets from. */
import crypto from 'node:crypto';
import { Role, type Printer, type Prisma } from '@prisma/client';
import { z } from 'zod';
import { AUTO_PRINT, DOTS, MAX_DOTS_HIGH, NAME_MAX, PRINTER_KINDS, type PrinterRow } from '@/lib/printers';
import { COPIES, PAPERS } from '@/lib/kitchen-settings';
import { auth } from './auth';
import { prisma } from './db';
import { accessibleSet, phoneOrderStaff } from './tenancy';
import { notApproved } from '@/lib/onboarding/approval';

export const printerStaff = (restaurantId?: string | null) => phoneOrderStaff(restaurantId, 'set up printers');

const MINUTE = 60_000;
/** A ticket the printer could not take for this long is not wanted any more. */
export const JOB_LIFE_MS = 30 * MINUTE;
const KEEP_MS = 48 * 60 * MINUTE;
/** Epson says when it printed. No word for this long: send it again. */
export const RESEND_MS = MINUTE;
const MAX_TRIES = 5;

const hash = (token: string) => crypto.createHash('sha256').update(token).digest('hex');
const num = z.number().int().min(0).max(65_535);
const Hardware = z.object({
  vendorId: num.optional(), productId: num.optional(), serialNumber: z.string().max(200).optional(),
  bluetooth: z.boolean().optional(), baudRate: z.number().int().min(1200).max(921_600).optional(), label: z.string().max(120).optional(),
}).strict();
const fields = {
  name: z.string().trim().min(1, 'Give the printer a name.').max(NAME_MAX),
  paper: z.enum(PAPERS),
  kitchen: z.boolean(), bill: z.boolean(), kitchenDefault: z.boolean(), billDefault: z.boolean(),
  copies: z.number().int().min(1).max(COPIES.length),
  autoPrint: z.enum(AUTO_PRINT),
  deviceId: z.string().min(8).max(80).nullish(), deviceName: z.string().trim().max(80).nullish(),
  hardware: Hardware.nullish(),
};
const id = z.string().min(1).max(100);
export const CreatePrinter = z.object({ restaurantId: id.optional(), branchId: id, kind: z.enum(PRINTER_KINDS), ...fields }).strict();
export const EditPrinter = z.object({ restaurantId: id.optional(), ...fields }).partial().strict();
type Fields = z.infer<z.ZodObject<typeof fields>>;

/** What is wrong with a printer as it would be saved, or null. */
export function printerProblem(p: { kind: string } & Partial<Fields>): string | null {
  if (!p.kitchen && !p.bill) return 'Choose what it prints: kitchen tickets, bills or both.';
  if (p.paper === 'A4' && p.kind !== 'SYSTEM') return 'Receipt printers use 58 mm or 80 mm paper.';
  if (p.kind !== 'NETWORK' && !p.deviceId) return 'This printer belongs to one device. Add it on that device.';
  return null;
}

const WITH_JOB = { jobs: { orderBy: { createdAt: 'desc' }, take: 1, select: { title: true, status: true, createdAt: true } } } satisfies Prisma.PrinterInclude;
/** Never includes the secret. */
export function printerView({ jobs, tokenHash: _t, createdAt: _c, updatedAt: _u, ...p }: Prisma.PrinterGetPayload<{ include: typeof WITH_JOB }>): PrinterRow {
  return JSON.parse(JSON.stringify({ ...p, lastJob: jobs[0] ?? null }));
}
export const listPrinters = async (where: Prisma.PrinterWhereInput) =>
  (await prisma.printer.findMany({ where, include: WITH_JOB, orderBy: { createdAt: 'asc' } })).map(printerView);

/** Saves one printer; as the default it takes that place from the others of its branch. */
export async function savePrinter(kind: Printer['kind'], branchId: string, data: Partial<Fields>, current?: Printer): Promise<{ printer: PrinterRow; token?: string }> {
  const clean = {
    ...data,
    hardware: (data.hardware ?? undefined) as Prisma.InputJsonValue | undefined,
    ...(kind === 'NETWORK' ? { deviceId: null, deviceName: null, hardware: undefined } : {}),
    ...(data.kitchen === false ? { kitchenDefault: false, autoPrint: 'off' } : {}),
    ...(data.bill === false ? { billDefault: false } : {}),
  };
  const auto = clean.autoPrint;
  const token = !current && kind === 'NETWORK' ? newToken() : undefined;
  const row = await prisma.$transaction(async (tx) => {
    for (const k of ['kitchenDefault', 'billDefault'] as const) {
      if (clean[k]) await tx.printer.updateMany({ where: { branchId, [k]: true, id: { not: current?.id } }, data: { [k]: false } });
    }
    const since = auto && auto !== 'off' && auto !== current?.autoPrint ? { autoSince: new Date() } : {};
    return current
      ? tx.printer.update({ where: { id: current.id }, data: { ...clean, ...since }, include: WITH_JOB })
      : tx.printer.create({ data: { ...(clean as Fields & { hardware?: Prisma.InputJsonValue }), ...since, kind, branchId, tokenHash: token && hash(token) }, include: WITH_JOB });
  });
  return { printer: printerView(row), token };
}

const newToken = () => crypto.randomBytes(24).toString('base64url');
/** A new address; the old one stops working at once. */
export async function renewAddress(printerId: string): Promise<string> {
  const token = newToken();
  await prisma.printer.update({ where: { id: printerId }, data: { tokenHash: hash(token), lastSeenAt: null, lastProblem: null, hardware: {} } });
  return token;
}

/** A printer this person may print with: staff of its restaurant (kitchen too), or an admin assistant. */
export async function usablePrinter(printerId: string): Promise<{ printer: Printer; manage: boolean; userId: string; restaurantId: string } | Response> {
  const user = (await auth())?.user;
  if (!user) return Response.json({ error: 'You are signed out. Please sign in again to continue.', reason: 'session_expired' }, { status: 401 });
  const gone = Response.json({ error: 'Printer not found.', reason: 'not_found' }, { status: 404 });
  const found = await prisma.printer.findUnique({ where: { id: printerId }, include: { branch: { select: { restaurantId: true, restaurant: { select: { status: true } } } } } });
  if (!found) return gone;
  const { branch, ...printer } = found;
  const { restaurantId } = branch;
  if (user.role === Role.ADMIN_ASSIST) return branch.restaurant.status === 'ACTIVE' ? { printer, manage: true, userId: user.id, restaurantId } : gone;
  if (user.role !== Role.ADMIN && user.role !== Role.KITCHEN) return gone;
  const entry = (await accessibleSet(user.id)).get(restaurantId);
  if (!entry || entry.branchIds?.includes(printer.branchId) === false) return gone;
  return { printer, manage: entry.role === Role.ADMIN && !notApproved(entry.restaurant), userId: user.id, restaurantId };
}

export const NewJob = z.object({
  title: z.string().trim().min(1).max(60),
  autoOrder: id.optional(),
  width: z.union([z.literal(DOTS['58']), z.literal(DOTS['80'])]),
  height: z.number().int().min(1).max(MAX_DOTS_HIGH),
  bits: z.string().max(Math.ceil((MAX_DOTS_HIGH * DOTS['80']) / 8 / 3) * 4).regex(/^[A-Za-z0-9+/]+=*$/),
}).strict();

/** Gives up on tickets nobody fetched. Old ones go for every printer, so those of a printer that never calls again do not stay. */
async function tidy(printerId: string, now: number) {
  await prisma.printJob.updateMany({ where: { printerId, status: { in: ['WAITING', 'SENT'] }, createdAt: { lt: new Date(now - JOB_LIFE_MS) } }, data: { status: 'FAILED', bits: null } });
  await prisma.printJob.deleteMany({ where: { createdAt: { lt: new Date(now - KEEP_MS) } } });
}

/** False when this order was already printed here by itself; null when the picture is not whole. */
export async function addJob(printerId: string, { bits, ...job }: z.infer<typeof NewJob>): Promise<boolean | null> {
  const data = Buffer.from(bits, 'base64');
  if (data.length !== (job.width / 8) * job.height) return null;
  await tidy(printerId, Date.now());
  const { count } = await prisma.printJob.createMany({ data: { ...job, printerId, bits: data }, skipDuplicates: true });
  return count > 0;
}

/** Marks the printer as calling and gives it back, or null for a wrong or old address. */
export async function printerCalling(token: string, maker: string, problem?: string | null, address?: string): Promise<Printer | null> {
  const p = await prisma.printer.findUnique({ where: { tokenHash: hash(token) } });
  if (!p) return null;
  const now = Date.now();
  const known = p.hardware as { maker?: string; address?: string } | null;
  const news = (problem !== undefined && problem !== p.lastProblem) || known?.maker !== maker || (!!address && known?.address !== address);
  // Printers call every few seconds: write only what changed, and "still there" once a minute.
  if (!news && p.lastSeenAt && now - p.lastSeenAt.getTime() < MINUTE) return p;
  const saved = await prisma.printer.update({ where: { id: p.id }, data: { lastSeenAt: new Date(now), ...(problem !== undefined ? { lastProblem: problem } : {}), hardware: { maker, address: address ?? known?.address } } });
  await tidy(p.id, now);
  return saved;
}

const OPEN = (printerId: string, jobId?: string | null) => ({ printerId, status: { in: ['WAITING' as const, 'SENT' as const] }, createdAt: { gt: new Date(Date.now() - JOB_LIFE_MS) }, ...(jobId ? { id: jobId } : { tries: { lt: MAX_TRIES } }) });
/** The oldest ticket still to print, or the named one. */
export const openJob = (printerId: string, jobId?: string | null) => prisma.printJob.findFirst({ where: OPEN(printerId, jobId), orderBy: { createdAt: 'asc' } });
export const jobSent = (jobId: string) => prisma.printJob.update({ where: { id: jobId }, data: { status: 'SENT', sentAt: new Date(), tries: { increment: 1 } } });
/** What the printer said about a ticket it fetched. Out of paper or an open cover: it waits, and that try does not count. */
export const ticketResult = (printerId: string, jobId: string, problem: string | null) =>
  prisma.printJob.updateMany({
    where: { id: jobId, printerId, status: 'SENT' },
    data: !problem ? { status: 'DONE', bits: null } : { status: 'WAITING', ...(problem === 'Printer reports a problem' ? {} : { tries: 0 }) },
  });

/** Star's status text ("410 Out of paper") in plain words, or null when all is well. */
export function starProblem(code: string | undefined): string | null {
  // Decodes %20 and +, and never fails on broken text.
  const text = new URLSearchParams(`c=${code ?? '200 OK'}`).get('c')!;
  if (/^2/.test(text)) return null;
  if (/paper|^41[01]/i.test(text)) return 'Out of paper';
  if (/cover|door|^420/i.test(text)) return 'Cover is open';
  return 'Printer reports a problem';
}

const EPSON: [RegExp, string][] = [[/EPTR_REC_EMPTY/, 'Out of paper'], [/EPTR_COVER_OPEN/, 'Cover is open'], [/EPTR_|DeviceNotFound|ERROR/i, 'Printer reports a problem']];
/** An Epson result: which ticket, whether it printed, and what is wrong. */
export function epsonResult(xml: string): { jobId: string | null; problem: string | null } {
  const code = xml.match(/\bcode="([^"]*)"/)?.[1] ?? '';
  const ok = /\bsuccess="(true|1)"/.test(xml);
  return { jobId: xml.match(/<printjobid>([\w-]{1,100})<\/printjobid>/)?.[1] ?? null, problem: ok ? null : EPSON.find(([re]) => re.test(code))?.[1] ?? 'Printer reports a problem' };
}

/** What an Epson printer gets when it asks: one ticket, or nothing. */
export async function epsonNext(printerId: string): Promise<string> {
  const job = await openJob(printerId);
  if (!job?.bits) return '';
  if (job.status === 'SENT' && job.sentAt && Date.now() - job.sentAt.getTime() < RESEND_MS) return '';
  await jobSent(job.id);
  return `<?xml version="1.0" encoding="utf-8"?>
<PrintRequestInfo Version="2.00"><ePOSPrint><Parameter><devid>local_printer</devid><timeout>10000</timeout><printjobid>${job.id}</printjobid></Parameter><PrintData><epos-print xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print"><image width="${job.width}" height="${job.height}" color="color_1" mode="mono">${Buffer.from(job.bits).toString('base64')}</image><cut type="feed"/></epos-print></PrintData></ePOSPrint></PrintRequestInfo>`;
}
