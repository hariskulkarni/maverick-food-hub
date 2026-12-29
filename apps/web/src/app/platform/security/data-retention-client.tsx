'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { RetentionPreviewRow } from '@/server/data-retention';

export function DataRetentionClient({ enabled, rows }: { enabled: boolean; rows: RetentionPreviewRow[] }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);

  async function save(next: boolean) {
    if (next && !window.confirm('Switch on automatic deletion?\n\nThe rows counted here are removed at the next daily run and cannot be brought back.')) return;
    setSaving(true);
    try {
      const res = await fetch('/api/platform/security', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ dataRetention: next })
      });
      if (!res.ok) throw new Error(await res.text());
      toast.success(next ? 'Automatic deletion is on.' : 'Automatic deletion is off.');
      router.refresh();
    } catch (e) {
      toast.error('Failed to update: ' + (e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardContent className="p-5 space-y-3">
        <div>
          <h3 className="font-semibold flex items-center gap-2">
            Delete old personal data
            <Badge variant={enabled ? 'success' : 'muted'}>{enabled ? 'On' : 'Off'}</Badge>
          </h3>
          <p className="text-sm text-muted-foreground max-w-xl">
            {enabled
              ? 'Old rows are removed once a day. Orders, payments, invoices and the audit log are never touched.'
              : 'Nothing is being deleted. The table shows what each rule would remove today. Orders, payments, invoices and the audit log are never touched.'}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-2 pr-4 font-medium">Data</th>
                <th className="py-2 pr-4 font-medium">Kept for</th>
                <th className="py-2 font-medium text-right">Rows due now</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className="py-2 pr-4">{r.label}</td>
                  <td className="py-2 pr-4 whitespace-nowrap">{r.days} days</td>
                  <td className="py-2 text-right tabular-nums">{r.due.toLocaleString('en-IN')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Button variant={enabled ? 'outline' : 'default'} disabled={saving} onClick={() => save(!enabled)}>
          {saving ? 'Saving…' : enabled ? 'Switch off' : 'Switch on'}
        </Button>
      </CardContent>
    </Card>
  );
}
