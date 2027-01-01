/**
 * POST /api/admin/menu/import/apply
 *
 * With `want: 'preview'`: where every row goes, what it changes, and what is uncertain. With `want: 'problems'`:
 * a workbook of the rows that cannot be used. Without `want`: saves the good rows, all
 * together or not at all, and only when nothing is uncertain and `check` still fits the menu.
 * Errors have the same shape as the upload route (`{ error, reason }`).
 */
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { audit } from '@/server/audit';
import { csrfGuard } from '@/server/http/csrf';
import { rateLimit } from '@/server/http/rate-limit';
import { log } from '@/server/log';
import { loadMenu } from '@/server/menu-history';
import { applyMenuImport, MenuFileSchema, planImport, previewImport, problemWorkbook } from '@/server/menu-io';
import { importRefusal, ReviewFields } from '@/server/menu-review';
import { novaryqBulkImportLock } from '@/server/novaryq/menu-master';
import { withBranch } from '../_helpers';
import { xlsxResponse } from '../../_tenant';

const id = z.string().min(1).max(100);
const Body = z.object({
  branchId: id.optional(),
  file: MenuFileSchema.optional(),
  /** Dishes only, as the onboarding form sends them. */
  rows: MenuFileSchema.shape.items,
  mode: z.enum(['both', 'add', 'update', 'replace']).default('both'),
  categoryIds: z.array(id).max(500).default([]),
  into: z.union([z.object({ categoryId: id }).strict(), z.object({ newCategory: z.string().trim().min(1).max(120) }).strict()]).optional(),
  ...ReviewFields,
  want: z.enum(['preview', 'problems']).optional(),
  /** For 'replace': how many dishes the person agreed to switch off. */
  confirmOff: z.number().int().min(0).optional(),
});

export async function POST(req: NextRequest) {
  // This path skips the middleware, so the cross-site check runs here.
  const blocked = csrfGuard(req, new URL(req.url).pathname);
  if (blocked) return blocked;
  // Excluded from the middleware limiter, like the upload.
  const rl = await rateLimit(req, { name: 'menu-import-apply', limit: 120, windowMs: 60_000 });
  if (!rl.ok) return rl.response;
  const parsed = Body.safeParse(await req.json().catch(() => null));

  return withBranch(parsed.data?.branchId, async (scope) => {
    const lock = await novaryqBulkImportLock(scope.restaurantId);
    if (lock) return lock;
    const file = parsed.data?.file ?? { items: parsed.data?.rows };
    if (!parsed.success || Object.values(file).every((r) => !r?.length)) {
      return Response.json(
        { error: 'These rows could not be read. Choose the file again. One sheet can have up to 5,000 rows.', reason: 'bad_body' },
        { status: 400 }
      );
    }
    const { want, confirmOff, ...body } = parsed.data;
    const options = { mode: body.mode, categoryIds: body.categoryIds, into: body.into, answers: body.answers, strict: true };

    try {
      if (want === 'preview') return Response.json({ ...(await previewImport(scope.branchId, file, options)), branch: { id: scope.branchId, name: scope.branchName } });
      if (want) return xlsxResponse(await problemWorkbook(planImport(await loadMenu(scope.branchId), scope.branchId, file, options), file), 'flavrly-rows-to-fix.xlsx');
      const summary = await applyMenuImport(scope.branchId, file, {
        ...options, check: body.check, actorId: scope.actorId, agreedOff: body.mode === 'replace' ? confirmOff ?? -1 : undefined,
      });
      await audit('menu.bulk_change', {
        actorId: scope.actorId, restaurantId: scope.restaurantId, entityType: 'Branch', entityId: scope.branchId,
        after: { ...summary, summary: `Imported a menu file: ${summary.created} new, ${summary.updated} changed, ${summary.switchedOff} switched off` },
      });
      return Response.json(summary);
    } catch (e) {
      const refusal = importRefusal(e);
      if (refusal) return refusal;
      // The import runs in a transaction, so nothing was saved. Log the real
      // cause for triage, but don't leak raw DB internals to the client.
      log.error({ err: e, branchId: scope.branchId }, 'menu import apply failed');
      return Response.json(
        { error: 'Saving the import failed. Your menu is unchanged. Try again.', reason: 'apply_failed' },
        { status: 500 }
      );
    }
  });
}
