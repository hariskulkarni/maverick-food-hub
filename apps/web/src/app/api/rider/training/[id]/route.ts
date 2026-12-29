/**
 * GET  /api/rider/training/[id]?lang= — one module: lessons, quiz (without
 *      answers), this rider's progress + retake eligibility, plus the legacy
 *      contentBlocks/contentBody/progress fields older app builds render.
 * POST /api/rider/training/[id] — "complete module" for modules without a
 *      quiz. A module with a quiz answers 409 quiz_required; see legacyComplete().
 */
import { NextRequest } from 'next/server';
import { riderLearner, actionResponse } from '@/server/training/learner-auth';
import { getLearnerModule, legacyComplete } from '@/server/training/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const who = await riderLearner(req.nextUrl.searchParams.get('lang'));
  if (who instanceof Response) return who;
  const mod = await getLearnerModule(who.learner, id, who.lang);
  if (!mod) return new Response('Not found', { status: 404 });
  return Response.json(mod);
}

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const who = await riderLearner(null);
  if (who instanceof Response) return who;
  // A score sent by the app is never trusted: quiz modules are graded by /quiz only.
  return actionResponse(await legacyComplete(who.learner, id, null));
}
