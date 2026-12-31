/**
 * POST /api/bug-reports: "Report a bug" from any page or rider app screen, signed in or not.
 * Multipart form: `report` (JSON, see BugReportInput) and an optional `picture`.
 * Never echoes input. Middleware has already checked the origin.
 */
import { NextRequest } from 'next/server';
import { Role } from '@prisma/client';
import { BUG_AREA_LABEL, BUG_PICTURE_MAX_BYTES } from '@/lib/bug-report';
import { auth } from '@/server/auth';
import { BugReportInput, createBugReport, type BugSender } from '@/server/bug-reports';
import { rateLimit } from '@/server/http/rate-limit';
import { log } from '@/server/log';
import { notifySuperAdmins } from '@/server/observability/alerts';
import { auth as riderAuth } from '@/server/rider-auth';
import { activeMembership } from '@/server/tenancy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_JSON = 64 * 1024;
const fail = (status: number, error: string) => Response.json({ error }, { status });

/** Who is asking, from the session only. A page under /rider, and the app, sign in with the rider token. */
async function senderOf(req: NextRequest, path: string): Promise<BugSender> {
  const rider = req.headers.has('authorization') || path.startsWith('/rider');
  const session = rider ? await riderAuth() : ((await auth()) ?? (await riderAuth()));
  if (!session?.user) return {};
  const staff = session.user.role === Role.ADMIN || session.user.role === Role.KITCHEN;
  const membership = staff ? await activeMembership() : null;
  return { userId: session.user.id, role: session.user.role, restaurantId: membership?.restaurant.id ?? null, branchId: session.user.branchId ?? null };
}

export async function POST(req: NextRequest) {
  const rl = await rateLimit(req, { name: 'bug-report', limit: 10, windowMs: 10 * 60_000 });
  if (!rl.ok) return rl.response;
  // Refused before the body is read into memory.
  if (Number(req.headers.get('content-length') ?? 0) > BUG_PICTURE_MAX_BYTES + 2 * MAX_JSON) return fail(413, 'The picture is too large. The maximum is 5 MB.');
  const all = await rateLimit(req, { name: 'bug-report-all', limit: 1000, windowMs: 86_400_000, ignoreIp: true });
  if (!all.ok) return all.response;

  const form = await req.formData().catch(() => null);
  const raw = form?.get('report');
  if (typeof raw !== 'string') return fail(400, 'The report could not be read.');
  if (raw.length > MAX_JSON) return fail(413, 'The report is too long.');
  let json: unknown = null;
  try {
    json = JSON.parse(raw);
  } catch {
    return fail(400, 'The report could not be read.');
  }
  const parsed = BugReportInput.safeParse(json);
  if (!parsed.success) return fail(400, parsed.error.issues.find((i) => i.path[0] === 'message')?.message ?? 'The report could not be read.');

  const file = form!.get('picture');
  if (file instanceof Blob && file.size > BUG_PICTURE_MAX_BYTES) return fail(413, 'The picture is too large. The maximum is 5 MB.');
  const picture = file instanceof Blob && file.size > 0 ? Buffer.from(await file.arrayBuffer()) : null;

  const sender = await senderOf(req, parsed.data.path).catch((e: unknown): BugSender => {
    log.warn({ err: e }, 'bug report: sender could not be read');
    return {};
  });
  try {
    const saved = await createBugReport(parsed.data, sender, picture);
    // One alert per half hour at most (the alert's own debounce), so reports cannot flood a mailbox.
    void notifySuperAdmins(
      { rule: 'bug_report', ruleKey: 'bug-report', severity: 'WARNING', title: `New bug report: ${BUG_AREA_LABEL[saved.area]}`, detail: 'Someone reported a bug. There may be more than one. Open the list to read it.', value: null, threshold: null },
      false,
      { path: '/platform/bugs', name: 'the bug reports' },
    );
    return Response.json({ id: saved.id, picture: saved.picture }, { status: 201 });
  } catch (e) {
    log.error({ err: e }, 'bug report could not be saved');
    return fail(500, 'The report could not be sent. Please try again.');
  }
}
