/**
 * Redis wiring, once per Node process, from src/instrumentation.ts: shared rate-limit counters
 * and the realtime bridge that carries live events between processes. Without REDIS_URL both stay
 * in memory, which is right for the single pm2 process.
 */
import { getCacheRuntime, buildRedisRateLimitStore } from '.';
import { setRateLimitStore } from '../http/rate-limit';
import { attachPubSubBridge } from '../realtime-pubsub';
import { log } from '../log';

export function startCache(): void {
  const runtime = getCacheRuntime();
  log.info({ backend: runtime.backend, prefix: runtime.prefix }, `[boot] cache backend: ${runtime.backend}`);
  if (runtime.backend !== 'redis') return;

  setRateLimitStore(buildRedisRateLimitStore());
  attachPubSubBridge();
  // Close cleanly, or ioredis logs "Connection is closed" on the next boot.
  process.once('SIGTERM', () => void runtime.close());
  process.once('SIGINT', () => void runtime.close());
}
