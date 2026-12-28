import { z } from 'zod';
import { maskSecret } from '@/server/crypto';
import { audit } from '@/server/audit';
import { removeTestKeys, saveTestKeys, testModeStatus } from '@/server/razorpay/test-mode';
import { readBody, withTestMode } from '@/server/razorpay/test-mode-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const text = (max: number) => z.string().trim().min(1).max(max);
const Keys = z.object({ keyId: text(64), keySecret: text(128), webhookSecret: text(128).min(16) });

export const GET = (req: Request) => withTestMode(req, ({ restaurantId }) => testModeStatus(restaurantId));

export const PUT = (req: Request) =>
  withTestMode(req, async ({ restaurantId, userId }) => {
    const keys = await readBody(req, Keys);
    await saveTestKeys(restaurantId, keys, userId);
    await audit('integration.connect', { actorId: userId, restaurantId, entityType: 'IntegrationCredential', entityId: `${restaurantId}:RAZORPAY_TEST`, after: { provider: 'RAZORPAY_TEST', keyId: maskSecret(keys.keyId) } });
    return testModeStatus(restaurantId);
  });

export const DELETE = (req: Request) =>
  withTestMode(req, async ({ restaurantId, userId }) => {
    await removeTestKeys(restaurantId);
    await audit('integration.disconnect', { actorId: userId, restaurantId, entityType: 'IntegrationCredential', entityId: `${restaurantId}:RAZORPAY_TEST` });
    return testModeStatus(restaurantId);
  });
