'use client';
/** A rider phone's status in words, for platform staff: the live map's rider panel and the device page. */
import { TriangleAlert } from 'lucide-react';
import { formatAgo } from '@/lib/live-fleet';
import { batteryLevel, networkLabel, type DeviceHealth, type DeviceReason } from '@/lib/rider-device';

export function ReasonLine({ reason }: { reason: DeviceReason }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-xs">
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
      <div>
        <div className="font-semibold text-foreground">{reason.text}</div>
        <div className="text-muted-foreground">{reason.action}</div>
      </div>
    </div>
  );
}

const PERMISSION: Record<string, string> = { ALWAYS: 'All the time', WHILE_USING: 'Only while open', DENIED: 'Not allowed' };
const onOff = (v: boolean | null) => (v == null ? null : v ? 'On' : 'Off');

export function DeviceFacts({ device: d, now }: { device: DeviceHealth; now: number }) {
  const battery = batteryLevel(d);
  const facts: [string, string | null, boolean?][] = [
    ['Battery', d.battery == null ? null : `${d.battery}%${d.charging ? ' ⚡' : ''}`, battery !== 'ok'],
    ['Network', d.network && networkLabel(d.network), d.network === 'NONE'],
    ['Location switch', onOff(d.gpsOn), d.gpsOn === false],
    ['Location permission', d.locationPermission && (PERMISSION[d.locationPermission] ?? null), !!d.locationPermission && d.locationPermission !== 'ALWAYS'],
    ['Location type', d.preciseLocation == null ? null : d.preciseLocation ? 'Precise' : 'Approximate', d.preciseLocation === false],
    ['Background use', d.batteryOptimised == null ? null : d.batteryOptimised ? 'Limited by the phone' : 'Unrestricted', !!d.batteryOptimised],
    ['Power saver', onOff(d.powerSaver), !!d.powerSaver],
    ['Notifications', onOff(d.notifications), d.notifications === false],
    ['Points waiting', d.queued == null ? null : String(d.queued)],
    ['App version', d.appVersion, d.outdated],
    ['Phone', [d.model, d.osVersion].filter(Boolean).join(' · ') || null],
  ];
  return (
    <div className="text-xs">
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
        {facts.map(([label, value, bad]) => value != null && (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className={bad ? 'font-semibold text-destructive' : 'font-medium'}>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1.5 text-muted-foreground">The phone reported this {formatAgo(d.at, now)}</p>
    </div>
  );
}
