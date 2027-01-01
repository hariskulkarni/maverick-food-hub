/**
 * POST /api/admin/menu/import
 *
 * Reads an uploaded .csv/.xlsx file, or rows pasted from a spreadsheet, and
 * returns them. Nothing is compared or saved here: ./apply shows what the rows
 * would do, and then does it.
 *
 * Form fields: `file` or `text`; `branchId`; `chosenCategory=1` when every dish
 * goes into one category, so a Category column is not needed; `columns`, the
 * person's own match of columns to ours as JSON.
 *
 * Error responses are JSON `{ error, reason? }` so the panel can render an
 * actionable toast. Reason `columns` comes with the columns of the file.
 */
import { NextRequest } from 'next/server';
import { csrfGuard } from '@/server/http/csrf';
import { z } from 'zod';
import { HEADER_ROWS, ITEM_COLUMNS, parseMenuFile, UnknownColumnsError } from '@/server/menu-io';
import { resolveBranchScope } from './_helpers';
import { rateLimit } from '@/server/http/rate-limit';

// Upload size guard. xlsx files balloon fast once a sheet has formatting; a
// 10 MB cap is generous for menu data (hundreds of items) but stops anyone
// from accidentally uploading a corrupted gigabyte-sized file.
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const col = z.number().int().min(1).max(16_384);
/** headerRow 0: the first row is already a dish. */
const Columns = z.preprocess(
  (v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch { return null; } },
  z.object({ headerRow: z.number().int().min(0).max(HEADER_ROWS), map: z.partialRecord(z.enum(ITEM_COLUMNS.map((c) => c.field) as [string, ...string[]]), col) })
    .transform((c) => ({ headerRow: c.headerRow, map: c.map as Record<string, number> }))
    .optional(),
);

export async function POST(req: NextRequest) {
  // This path skips the middleware, so the cross-site check runs here.
  const blocked = csrfGuard(req, new URL(req.url).pathname);
  if (blocked) return blocked;
  // Excluded from the middleware limiter (large body) — rate-limit here.
  const rl = await rateLimit(req, { name: 'menu-import', limit: 20, windowMs: 60_000 });
  if (!rl.ok) return rl.response;

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json(
      { error: 'Could not read the upload. Try again.', reason: 'bad_form' },
      { status: 400 }
    );
  }
  const scope = await resolveBranchScope((form.get('branchId') as string) || null);
  if ('error' in scope) return scope.error;

  const text = form.get('text');
  const pasted = typeof text === 'string';
  const file = pasted ? new File([text], 'pasted rows') : form.get('file');
  if (!(file instanceof File)) {
    return Response.json(
      { error: 'No file attached. Choose a CSV or .xlsx file and retry.', reason: 'no_file' },
      { status: 400 }
    );
  }
  if (file.size === 0) {
    return Response.json(
      { error: pasted ? 'Paste some rows first.' : 'The file is empty.', reason: 'empty_file' },
      { status: 400 }
    );
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return Response.json(
      { error: `File is ${(file.size / (1024 * 1024)).toFixed(1)} MB. The limit is 10 MB. Remove sheets you do not need, or split it.`, reason: 'too_large' },
      { status: 413 }
    );
  }

  // Reject obviously-wrong file types BEFORE invoking ExcelJS, so the user
  // gets a fast, friendly hint instead of a parser stack trace. ExcelJS's
  // errors for non-spreadsheet inputs are not great UX.
  const lowerName = file.name.toLowerCase();
  const ok = lowerName.endsWith('.csv') || lowerName.endsWith('.xlsx');
  if (!pasted && !ok) {
    return Response.json(
      { error: 'Unsupported file type. Upload a .csv or .xlsx (use the blank template if unsure).', reason: 'wrong_type' },
      { status: 415 }
    );
  }

  const match = Columns.safeParse(form.get('columns') ?? undefined);
  if (!match.success) return Response.json({ error: 'Match the columns again.', reason: 'bad_columns' }, { status: 400 });

  const buffer = Buffer.from(await file.arrayBuffer());
  const restaurant = { id: scope.restaurantId, name: scope.restaurantName };
  try {
    const parsed = await parseMenuFile(buffer, file.name, { match: match.data, needCategory: form.get('chosenCategory') !== '1', pasted });
    if (Object.values(parsed.file).every((rows) => rows.length === 0)) {
      return Response.json({ error: 'No filled-in rows found.', reason: 'no_rows' }, { status: 422 });
    }
    return Response.json({ ...parsed, fields: ITEM_COLUMNS, restaurant });
  } catch (e) {
    return Response.json(
      {
        error: (e as Error).message || 'Could not read that file.',
        ...(e instanceof UnknownColumnsError ? { reason: 'columns', columns: e.columns, fields: ITEM_COLUMNS } : { reason: 'parse' }),
      },
      { status: 422 }
    );
  }
}
