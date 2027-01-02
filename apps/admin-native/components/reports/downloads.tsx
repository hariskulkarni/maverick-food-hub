import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Txt } from '@/components/ui';
import { lastDays, rangeProblem, reportFile, reportPath, type Report } from '@/lib/reports';
import { space } from '@/lib/theme';
import { useExport } from './export';
import { RangePicker } from './range';

/** One choice of days for all reports, and a CSV and an Excel file of each. */
export function Downloads({ base, reports }: { base: string; reports: Report[] }) {
  const [range, setRange] = useState(() => lastDays(30));
  const files = useExport();
  const off = !!rangeProblem(range) || !!files.busy;
  return (
    <>
      <RangePicker value={range} onChange={setRange} />
      {reports.map((r) => (
        <Card key={r.slug}>
          <Txt v="heading" accessibilityRole="header">{r.title}</Txt>
          <Txt v="small" color="muted">{r.description}</Txt>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            {(['csv', 'xlsx'] as const).map((type) => {
              const name = reportFile(r.slug, range, type);
              return <Button key={type} kind={type === 'xlsx' ? 'soft' : 'outline'} icon="download-outline" title={type === 'xlsx' ? 'Excel' : 'CSV'} style={{ flex: 1 }} busy={files.busy === name} disabled={off} onPress={() => void files.get(reportPath(base, r.slug, range, type), name)} />;
            })}
          </View>
        </Card>
      ))}
      {files.sheet}
    </>
  );
}
