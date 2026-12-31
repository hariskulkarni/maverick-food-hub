/**
 * Seed the Flavrly starter training library (riders, kitchen, restaurant admins).
 *
 * IDEMPOTENT + MIGRATION-SAFE:
 *   • Modules are matched by `slug`; failing that, a pre-v2 row with one of the
 *     module's `legacyAliases` titles is ADOPTED (same id → rider progress and
 *     backfilled certificates survive).
 *   • A module that already has lessons is left alone (admin edits are never
 *     clobbered) unless `--update` or `--force` is passed. `--update` rewrites
 *     only modules whose text differs and that nobody changed in the console;
 *     it keeps the version, so certificates stay valid, and keeps the
 *     required / active / blocks-shift switches as they are on the site.
 *   • When content replaces a module learners already hold certificates for,
 *     the version is bumped so they re-certify on the new content.
 *   • Nothing is ever deleted.
 *
 * Run:  npm run db:seed:training            (from apps/web)
 *       npm run db:seed:training -- --update [--dry-run]
 *       npm run db:seed:training -- --force (re-apply seed content, bumps versions)
 */
import { loadEnvConfig } from '@next/env';
import { PrismaClient } from '@prisma/client';
import { SEED_LIBRARY, sameContent } from '../src/server/training/seed-content';
import { applyModuleContent } from '../src/server/training/authoring';
import type { SeedModule } from '../src/server/training/types';

loadEnvConfig(process.cwd());
const prisma = new PrismaClient();
const FORCE = process.argv.includes('--force');
const UPDATE = process.argv.includes('--update');
const DRY_RUN = process.argv.includes('--dry-run');

async function findExisting(def: SeedModule) {
  const bySlug = await prisma.trainingModule.findUnique({ where: { slug: def.slug } });
  if (bySlug) return bySlug;
  if (!def.legacyAliases?.length) return null;
  return prisma.trainingModule.findFirst({
    where: { slug: null, title: { in: def.legacyAliases, mode: 'insensitive' } },
    orderBy: { createdAt: 'asc' },
  });
}

async function main() {
  if (DRY_RUN && FORCE) throw new Error('--dry-run works with --update only');
  const summary = { created: 0, updated: 0, unchanged: 0, edited: 0, adopted: 0, skipped: 0, forced: 0, bumped: 0 };
  for (const def of SEED_LIBRARY) {
    const existing = await findExisting(def);
    const content = {
      title: def.title,
      summary: def.summary,
      category: def.category,
      audience: def.audience,
      durationMin: def.durationMin,
      order: def.order,
      isRequired: def.isRequired,
      isActive: true,
      blocksShift: def.blocksShift ?? false,
      passMarkPct: def.passMarkPct,
      maxAttempts: def.maxAttempts,
      retakeCooldownMin: def.retakeCooldownMin,
      dueDays: def.dueDays,
      translations: def.translations ?? null,
      lessons: def.lessons.map((l) => ({ ...l, id: undefined, body: l.body ?? '' })),
      questions: def.questions.map((q) => ({ ...q, id: undefined })),
    };

    if (!existing) {
      if (DRY_RUN) {
        summary.created++;
        console.log(`  + would create ${def.slug}`);
        continue;
      }
      const created = await prisma.trainingModule.create({
        data: { slug: def.slug, title: def.title, contentBody: def.summary, category: def.category, audience: def.audience, contentVersion: 2 },
      });
      await prisma.$transaction((tx) => applyModuleContent(tx, created.id, content), { timeout: 30_000 });
      summary.created++;
      console.log(`  + created  ${def.slug}`);
      continue;
    }

    if (!existing.slug && !DRY_RUN) await prisma.trainingModule.update({ where: { id: existing.id }, data: { slug: def.slug } });
    const byOrder = { where: { moduleId: existing.id }, orderBy: { order: 'asc' } } as const;
    const [lessons, questions] = await Promise.all([prisma.trainingLesson.findMany(byOrder), prisma.trainingQuestion.findMany(byOrder)]);
    const lessonCount = lessons.length;
    if (lessonCount > 0 && UPDATE && !FORCE) {
      const byHand = await prisma.auditLog.count({
        where: { entityType: 'TrainingModule', entityId: existing.id, action: { in: ['training.module.create', 'training.module.update', 'training.module.version_bump'] } },
      });
      const state = sameContent(def, existing, lessons, questions) ? 'unchanged' : byHand ? 'edited' : 'updated';
      summary[state]++;
      if (state === 'unchanged') continue;
      console.log(state === 'edited' ? `  = kept     ${def.slug} (changed in the console)` : `  ~ ${DRY_RUN ? 'would update' : 'updated '} ${def.slug}`);
      if (state === 'edited' || DRY_RUN) continue;
      // Reuse the rows in place: learners keep the lessons they have finished.
      const { isRequired: _r, isActive: _a, blocksShift: _b, ...text } = content;
      const update = {
        ...text,
        lessons: content.lessons.map((l, i) => ({ ...l, id: lessons[i]?.id })),
        questions: content.questions.map((q, i) => ({ ...q, id: questions[i]?.id })),
      };
      await prisma.$transaction((tx) => applyModuleContent(tx, existing.id, update), { timeout: 30_000 });
      continue;
    }
    if (lessonCount > 0 && !FORCE) {
      summary.skipped++;
      console.log(`  = kept     ${def.slug} (already has ${lessonCount} lessons; use --update or --force to overwrite)`);
      continue;
    }
    if (DRY_RUN) {
      summary.adopted++;
      console.log(`  ~ would fill ${def.slug}`);
      continue;
    }
    const certs = await prisma.trainingCertificate.count({ where: { moduleId: existing.id, moduleVersion: existing.version } });
    const bumpVersion = certs > 0;
    await prisma.$transaction((tx) => applyModuleContent(tx, existing.id, { ...content, bumpVersion }), { timeout: 30_000 });
    if (lessonCount > 0) summary.forced++;
    else summary.adopted++;
    if (bumpVersion) summary.bumped++;
    console.log(
      `  ~ ${lessonCount > 0 ? 'forced ' : 'adopted'} ${def.slug} ← "${existing.title}"${bumpVersion ? ` (v${existing.version}→v${existing.version + 1}, ${certs} learner(s) must re-certify)` : ''}`,
    );
  }
  console.log(`\n→ done: ${JSON.stringify(summary)}`);
}

main()
  .catch((e) => {
    console.error('Training seed failed:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
