import { requireCapabilityApi } from '@/server/api-auth';
import { audit } from '@/server/audit';
import { formatIst, istDayKey } from '@/lib/ist';
import { SIGNAL_LABEL } from '@/lib/rider-device';
import { csvResponse } from '@/server/reports/csv';
import { loadDeviceRows } from '@/server/rider-insights/devices';

/** GET /api/platform/riders/devices/export: the phone status page as CSV. riders:read, audited. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEADERS = [
  'rider_id', 'name', 'phone', 'status', 'set_offline_by_silence', 'last_contact_ist', 'last_gps_fix_ist', 'reason', 'action',
  'battery_percent', 'charging', 'network', 'location_switch_on', 'location_permission', 'precise_location', 'battery_limited',
  'power_saver', 'notifications', 'points_waiting', 'app_version', 'app_outdated', 'model', 'os', 'phone_reported_ist',
];
const ist = (iso?: string | null) => (iso ? formatIst(new Date(iso), { dateStyle: 'short', timeStyle: 'medium' }) : '');

export async function GET() {
  const gate = await requireCapabilityApi('riders:read');
  if (gate instanceof Response) return gate;
  const rows = await loadDeviceRows();
  await audit('rider.insights.export', { actorId: gate.user.id, actorRole: gate.user.role, entityType: 'RiderProfile', after: { kind: 'devices', rows: rows.length } });
  return csvResponse({
    headers: HEADERS,
    rows: rows.map(({ device: d, ...r }) => [
      r.riderId, r.name, r.phone, SIGNAL_LABEL[r.state], r.autoOffline, ist(r.seenAt), ist(r.fixAt), r.reason?.text, r.reason?.action,
      d?.battery, d?.charging, d?.network, d?.gpsOn, d?.locationPermission, d?.preciseLocation, d?.batteryOptimised,
      d?.powerSaver, d?.notifications, d?.queued, d?.appVersion, d?.outdated, d?.model, d?.osVersion, ist(d?.at),
    ]),
    filename: `flavrly-rider-phones-${istDayKey(new Date())}.csv`,
  });
}
