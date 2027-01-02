import { useState } from 'react';
import { useExport } from '@/components/reports/export';
import { RangePicker } from '@/components/reports/range';
import { Button, Screen, Txt } from '@/components/ui';
import { lastDays, rangeProblem, reportFile } from '@/lib/reports';

const MAX_DAYS = 93;

export default function PgExport() {
  const [range, setRange] = useState(() => lastDays(30));
  const files = useExport();
  const off = !!rangeProblem(range, MAX_DAYS) || !!files.busy;
  const get = (type: 'csv' | 'xlsx') => void files.get(`/api/admin/pg/report?from=${range.from}&to=${range.to}&format=${type}`, reportFile('pg-reconciliation', range, type));
  return (
    <Screen title="Export reconciliation" back>
      <Txt color="muted">One row for each payment: expected, confirmed by the bank, refunds, and the commission owed to Flavrly. Money goes straight to your bank, so there is no gateway fee or Flavrly payout.</Txt>
      <RangePicker value={range} onChange={setRange} maxDays={MAX_DAYS} />
      <Button icon="download-outline" title="Excel" disabled={off} busy={files.busy?.endsWith('xlsx')} onPress={() => get('xlsx')} />
      <Button kind="outline" icon="download-outline" title="CSV" disabled={off} busy={files.busy?.endsWith('csv')} onPress={() => get('csv')} />
      {files.sheet}
    </Screen>
  );
}
