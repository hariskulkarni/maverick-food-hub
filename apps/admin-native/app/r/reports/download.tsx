import { Downloads } from '@/components/reports/downloads';
import { Screen, Txt } from '@/components/ui';
import { RESTAURANT_REPORTS } from '@/lib/reports';

export default function DownloadReports() {
  return (
    <Screen title="Download a report" back>
      <Txt color="muted">Choose the days, then the file. Some reports hold names and phone numbers of customers: share them only with people who need them.</Txt>
      <Downloads base="/api/admin/reports" reports={RESTAURANT_REPORTS} />
    </Screen>
  );
}
