/**
 * Where a network printer calls in. Its secret is in the address, because printers cannot send anything else.
 * Star CloudPRNT: POST JSON asks, GET fetches, DELETE confirms. Epson Server Direct Print: POST form data for both.
 */
import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { epsonNext, epsonResult, jobSent, openJob, printerCalling, starProblem, ticketResult } from '@/server/printers';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ token: string }> };
const NO_STORE = { 'Cache-Control': 'no-store' };
const unknown = () => new Response('Unknown printer address.', { status: 404, headers: NO_STORE });
const xml = (body: string) => new Response(body, { headers: { ...NO_STORE, 'Content-Type': 'text/xml; charset=utf-8' } });
const MAX_BODY = 64 * 1024;
const macOf = (v: unknown) => (typeof v === 'string' && /^[0-9a-f:.-]{12,17}$/i.test(v) ? v.toLowerCase() : undefined);

export async function POST(req: NextRequest, { params }: Ctx) {
  const { token } = await params;
  const text = await req.text();
  if (text.length > MAX_BODY) return new Response(null, { status: 413 });

  if (text.trimStart().startsWith('{')) {
    let star: { printerMAC?: unknown; statusCode?: unknown };
    try { star = JSON.parse(text); } catch { return new Response(null, { status: 400 }); }
    const problem = starProblem(typeof star.statusCode === 'string' ? star.statusCode : undefined);
    const p = await printerCalling(token, 'Star', problem, macOf(star.printerMAC));
    if (!p) return unknown();
    const job = problem ? null : await openJob(p.id);
    return Response.json(job ? { jobReady: true, mediaTypes: ['image/png'], jobToken: job.id } : { jobReady: false }, { headers: NO_STORE });
  }

  const form = new URLSearchParams(text);
  const type = form.get('ConnectionType');
  if (type === 'SetResponse') {
    const result = epsonResult(form.get('ResponseFile') ?? '');
    const p = await printerCalling(token, 'Epson', result.problem);
    if (!p) return unknown();
    if (result.jobId) await ticketResult(p.id, result.jobId, result.problem);
    return xml('');
  }
  if (type !== 'GetRequest') return new Response(null, { status: 400 });
  // Asking says nothing about paper or cover, so a known problem stays until a ticket prints.
  const p = await printerCalling(token, 'Epson');
  return p ? xml(await epsonNext(p.id)) : unknown();
}

export async function GET(req: NextRequest, { params }: Ctx) {
  const p = await printerCalling((await params).token, 'Star', undefined, macOf(req.nextUrl.searchParams.get('mac')));
  if (!p) return unknown();
  const type = req.nextUrl.searchParams.get('type');
  if (type && type !== 'image/png') return new Response(null, { status: 415 });
  const job = await openJob(p.id, req.nextUrl.searchParams.get('token'));
  if (!job?.bits) return new Response(null, { status: 404, headers: NO_STORE });
  await jobSent(job.id);
  // One byte per dot for the PNG: black where the bit is 1.
  const dots = Buffer.alloc(job.width * job.height, 255);
  for (let i = 0; i < dots.length; i++) if (job.bits[i >> 3]! & (0x80 >> (i & 7))) dots[i] = 0;
  const png = await sharp(dots, { raw: { width: job.width, height: job.height, channels: 1 } }).png().toBuffer();
  return new Response(new Uint8Array(png), { headers: { ...NO_STORE, 'Content-Type': 'image/png', 'X-Star-Cut': 'full; feed=true', 'X-Star-ImageDitherPattern': 'none' } });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const q = req.nextUrl.searchParams;
  const problem = starProblem(q.get('code') ?? undefined);
  const p = await printerCalling((await params).token, 'Star', problem, macOf(q.get('mac')));
  if (!p) return unknown();
  const job = await openJob(p.id, q.get('token'));
  if (job) await ticketResult(p.id, job.id, problem);
  return new Response(null, { status: 200, headers: NO_STORE });
}
