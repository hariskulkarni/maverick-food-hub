/**
 * Next.js instrumentation hook — settings check, Observability Center and Redis boot.
 *
 * This app uses the `src/` layout, so Next loads only this file (never one in apps/web/).
 *
 * The `if (process.env.NEXT_RUNTIME === 'nodejs') { await import(...) }` shape is
 * load-bearing: webpack constant-folds the condition and drops the Node-only
 * import from the Edge bundle. An early `return` does NOT get that treatment.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // Not in a try: an unsafe setting must stop the server. The deploy then returns to the previous build.
    const { envProblems } = await import('./server/env-check');
    const problems = envProblems();
    if (problems.length) throw new Error(`Refusing to start: ${problems.join('; ')}`);
    try {
      await import('./i18n/server');
    } catch {
      /* without it every page is in English */
    }
    try {
      const { startObservability } = await import('./server/observability/boot');
      startObservability();
    } catch {
      /* observability must never stop the app */
    }
    try {
      const { startCache } = await import('./server/cache/boot');
      startCache();
    } catch {
      /* the in-memory fallback keeps working */
    }
    try {
      const { watchOrderEvents } = await import('./server/changes');
      watchOrderEvents();
    } catch {
      /* staff screens go on with their timers */
    }
  }
}

/**
 * Every uncaught exception in a route handler, server component or server
 * action lands in the observability error store (route-aware, redacted, deduped).
 */
export async function onRequestError(
  err: unknown,
  request: { path: string; method: string; headers: Record<string, string | string[] | undefined> },
  context: { routerKind: string; routePath: string; routeType: string; renderSource?: string },
) {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      const { captureRequestError } = await import('./server/observability/boot');
      await captureRequestError(err, request, context);
    } catch {
      /* never throw from the error hook */
    }
  }
}
