import { PosterCard } from '@/components/guests/poster';
import { Note } from '@/components/menu/parts';
import { Screen, Txt } from '@/components/ui';
import { KIT_COPY } from '@/lib/guests-poster';
import { picture } from '@/lib/menu';
import { useLoad } from '@/lib/use-load';

interface Kit { restaurant: { name: string; logoUrl: string | null }; qr: { code: string; url: string; png: string; scanCount: number } }

export default function ReviewKit() {
  const load = useLoad<Kit>('/api/app/admin/guests/review-kit');
  const d = load.data;
  return (
    <Screen title="Review QR kit" back load={load}>
      {d && (
        <>
          <Txt color="muted">Put a table tent on tables or an insert in delivery bags. Scans open a page where guests rate their visit and can review you on Google.</Txt>
          <Txt v="strong">{`Scanned ${d.qr.scanCount} times so far`}</Txt>
          <Note tone="info">{"Don't add offers, discounts or freebies for reviews to this card, and don't ask guests to review while staff watch."}</Note>
          <PosterCard file={`review-${d.qr.code}`} poster={{ name: d.restaurant.name, logo: picture(d.restaurant.logoUrl), ...KIT_COPY, png: d.qr.png, url: d.qr.url }} />
        </>
      )}
    </Screen>
  );
}
