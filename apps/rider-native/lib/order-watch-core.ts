/**
 * Rules for order alerts with no phone parts, tested in apps/web/__tests__/lib/rider-order-watch.test.ts:
 * import nothing native here.
 */
export interface WatchedAssignment {
  id: string;
  orderId: string;
  status: string;
  order: { code: string; status: string };
}

/** Assigned to this rider and not answered yet: these ring until the rider reacts. */
export const waiting = (list: WatchedAssignment[]) =>
  list.filter((a) => a.status === 'PENDING').map((a) => ({ id: a.id, code: a.order.code, orderId: a.orderId }));

/** Accepted orders whose food the kitchen finished since the last look. `known` null: the first look, nothing is new. */
export function foodReadyNow(known: Record<string, string> | null, list: WatchedAssignment[]) {
  const ready = list.filter((a) => a.status === 'ACCEPTED' && a.order.status === 'READY' && known?.[a.id] && known[a.id] !== 'READY');
  return { ready, known: Object.fromEntries(list.map((a) => [a.id, a.order.status])) };
}

/** On a delivery: a new order in the pool must not startle a rider in traffic. The server push still comes. */
export const delivering = (list: WatchedAssignment[]) => list.some((a) => a.status === 'ACCEPTED' || a.status === 'PICKED_UP');

const KEEP = 200;
/** Orders in the pool that were not there before. `known` null: the first look after going online, nothing is new. */
export function freshInPool<T extends { orderId: string }>(known: string[] | null, pool: T[]): { fresh: T[]; known: string[] } {
  const before = new Set(known ?? []);
  const unseen = pool.filter((o) => !before.has(o.orderId));
  return { fresh: known ? unseen : [], known: [...(known ?? []), ...unseen.map((o) => o.orderId)].slice(-KEEP) };
}

/** Read from the phone for the phone check screen only. Never sent. */
export interface AlarmStatus {
  notifications: boolean;
  channel: boolean;
  fullScreen: boolean;
  battery: boolean;
  disturb: boolean;
  /** 0 to 1 */
  volume: number;
}
export type AlarmCheck = 'channel' | 'fullScreen' | 'volume' | 'disturb';
export const ALARM_CHECKS: AlarmCheck[] = ['channel', 'volume', 'fullScreen', 'disturb'];

/** What keeps an order from being heard or seen on this phone. */
export function alarmProblems(s: AlarmStatus): AlarmCheck[] {
  const bad: Record<AlarmCheck, boolean> = { channel: !s.channel, fullScreen: !s.fullScreen, volume: s.volume < 0.5, disturb: s.disturb };
  return ALARM_CHECKS.filter((id) => bad[id]);
}
