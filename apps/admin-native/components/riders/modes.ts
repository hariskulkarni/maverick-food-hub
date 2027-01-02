import type { Roster } from '@/lib/map-data';

export const MODES: { id: Roster['dispatch']['riderDispatchMode']; title: string; body: string }[] = [
  { id: 'FLEET_ONLY', title: 'Flavrly riders only', body: 'Ready orders go to all Flavrly riders. Any rider on duty can take them.' },
  { id: 'DEDICATED_ONLY', title: 'Your own riders only', body: 'Only your own riders can take your orders. An order waits until one of them is free.' },
  { id: 'DEDICATED_FIRST', title: 'Your own riders first', body: 'Your riders are asked first. If none takes the order in time, all Flavrly riders can take it.' },
];
