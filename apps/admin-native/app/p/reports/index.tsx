import { Downloads } from '@/components/reports/downloads';
import { Screen, Txt } from '@/components/ui';
import { PLATFORM_REPORTS } from '@/lib/reports';

export default function PlatformReports() {
  return (
    <Screen title="Reports" back>
      <Txt color="muted">Choose the days, then the file. Some reports hold names and phone numbers of customers: share them only with people who need them.</Txt>
      <Downloads base="/api/platform/reports" reports={PLATFORM_REPORTS} />
    </Screen>
  );
}
