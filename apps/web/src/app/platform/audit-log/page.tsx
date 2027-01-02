import { loadAuditLog } from '@/server/platform-audit-log';
import { requireSuperAdmin } from '@/server/tenancy';
import { takeParam } from '@/lib/load-older';
import { AuditClient } from './audit-client';

export const metadata = { title: 'Platform · Audit log' };
export const dynamic = 'force-dynamic';

export default async function AuditLogPage({
  searchParams
}: {
  searchParams: Promise<{ actorId?: string; action?: string; entityType?: string; from?: string; to?: string; q?: string; take?: string }>;
}) {
  await requireSuperAdmin();
  const sp = await searchParams;

  const { rows, total, facets } = await loadAuditLog(sp, takeParam(sp.take, 200));

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl">
      <header>
        <h1 className="display text-3xl font-semibold">Audit log</h1>
        <p className="text-sm text-muted-foreground mt-1">Every admin action, append-only. Investigate disputes by filtering on actor, entity, or time.</p>
      </header>
      <AuditClient
        initial={JSON.parse(JSON.stringify(rows))}
        total={total}
        filters={{
          actorId: sp.actorId ?? '',
          action: sp.action ?? '',
          entityType: sp.entityType ?? '',
          from: sp.from ?? '',
          to: sp.to ?? '',
          q: sp.q ?? ''
        }}
        facets={facets}
      />
    </div>
  );
}
