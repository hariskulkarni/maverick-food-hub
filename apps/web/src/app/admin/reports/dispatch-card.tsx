import { Card, CardContent } from '@/components/ui/card';
import { loadDispatchStats } from '@/server/restaurant-reports';

/**
 * Kitchen & dispatch (last 30 IST days) for one restaurant: how often the
 * kitchen taps "Food ready", how accurate prep predictions are, and how long
 * food / riders wait. Server component; one aggregate SQL round-trip.
 */
export async function DispatchCard({ restaurantId }: { restaurantId: string }) {
  const { data, prep } = await loadDispatchStats(restaurantId);
  if (!data) {
    return <Card><CardContent className="p-5 text-sm text-muted-foreground">Kitchen &amp; dispatch stats are unavailable right now.</CardContent></Card>;
  }
  const s = data.summary;
  const m = (v: number | null) => (v == null ? '—' : `${v} min`);
  return (
    <Card><CardContent className="p-5">
      <h3 className="font-semibold">Kitchen &amp; dispatch (30 days)</h3>
      <p className="mb-3 text-xs text-muted-foreground">Tap <span className="font-medium">Food ready</span> on the kitchen board the moment food is packed — it times rider arrival and sharpens your prep estimate.</p>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
        <Stat label="Food-ready tap rate" value={s.readyTapRatePct == null ? '—' : `${s.readyTapRatePct}%`} />
        <Stat label="Typical prep (P50 / P90)" value={prep && prep.samples > 0 ? `${prep.p50Min} / ${prep.p90Min} min` : '—'} hint={prep ? `${prep.samples} orders, nightly` : 'computed nightly'} />
        <Stat label="Food waiting for rider" value={m(s.foodWaitingForRiderMin.p50)} />
        <Stat label="Rider wait at your counter" value={m(s.riderWaitAtRestaurantMin.p50)} />
        <Stat label="Prep estimate error" value={s.prepError.maeMin == null ? '—' : `±${s.prepError.maeMin} min`} />
        <Stat label="On time vs promise" value={s.onTimePct == null ? '—' : `${s.onTimePct}%`} />
        <Stat label="Delivery orders" value={String(s.orders)} />
        <Stat label="Unassigned > 5 min now" value={String(data.unassignedOver5MinLive)} />
      </div>
    </CardContent></Card>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-md border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-semibold">{value}</div>
      {hint && <div className="text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  );
}
