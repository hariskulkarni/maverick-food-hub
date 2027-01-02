/**
 * Publishes an Android build on the website. Run by .github/workflows/publish-app.yml through scripts/server-ops.sh:
 *   publish-app.ts <admin|rider|kitchen> <version name> <version code> <oldest supported code> <sha256> <notes, base64>  < app.apk
 * Same storage, rules and audit entries as /platform/app-releases. Running it again with the same build changes nothing.
 */
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

if (existsSync('.env')) process.loadEnvFile('.env');

async function main() {
  const [app = '', versionName = '', code = '', min = '', sha256 = '', notes = ''] = process.argv.slice(2);
  const versionCode = Number(code);
  const minSupportedVersionCode = Number(min);
  if (!/^(admin|rider|kitchen)$/.test(app) || !/^\d+(\.\d+){1,3}$/.test(versionName) || !(versionCode > 0) || !(minSupportedVersionCode > 0)
    || minSupportedVersionCode > versionCode || !/^[0-9a-f]{64}$/.test(sha256)) throw new Error('Bad arguments.');
  const { prisma } = await import('../src/server/db');
  const { activateRelease, storeApkStream } = await import('../src/server/app-releases');
  const { audit } = await import('../src/server/audit');
  const { privateUploadsRoot } = await import('../src/server/storage');
  const scope = { app, platform: 'ANDROID', channel: 'STABLE' } as const;
  const actor = { actorId: null, actorRole: 'SYSTEM', entityType: 'AppRelease' };
  try {
    let release = await prisma.appRelease.findFirst({ where: { ...scope, versionCode } });
    if (release && release.sha256 !== sha256) throw new Error(`Version code ${versionCode} is already published with another file.`);
    if (!release) {
      const fileName = `flavrly-${app}-${versionName}.apk`;
      const file = await storeApkStream(Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>, fileName);
      if (file.sha256 !== sha256) {
        rmSync(path.join(privateUploadsRoot(), file.ref.replace('private:', '')), { force: true });
        throw new Error('The file arrived damaged. Nothing was published.');
      }
      release = await prisma.appRelease.create({
        data: {
          ...scope, versionName, versionCode, minSupportedVersionCode, fileRef: file.ref, fileName, sha256, fileSize: file.size,
          releaseNotes: Buffer.from(notes, 'base64').toString('utf8').trim().slice(0, 4000) || null,
        },
      });
      await audit('app_release.publish', { ...actor, entityId: release.id, after: { ...scope, versionName, versionCode, sha256, source: 'workflow' } });
    }
    if (!release.isActive) {
      const { previous } = await activateRelease(release.id);
      await audit('app_release.activate', {
        ...actor, entityId: release.id,
        before: previous ? { activeReleaseId: previous.id, versionCode: previous.versionCode } : null,
        after: { activeReleaseId: release.id, versionCode },
      });
    }
    console.log(`Live: ${app} ${versionName} (${versionCode})`);
  } finally {
    await prisma.$disconnect();
  }
}
main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message.slice(0, 300) : 'failed'); process.exit(1); });
