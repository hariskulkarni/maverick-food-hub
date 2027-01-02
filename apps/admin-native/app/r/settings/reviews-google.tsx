import { useState } from 'react';
import { Badge, Button, Card, Field, Row, Screen, Txt, useFeedback } from '@/components/ui';
import { Note, Pick } from '@/components/menu/parts';
import { STATUS, useReviewConfig } from '@/components/settings/reviews';
import { api } from '@/lib/api';
import { saidBy } from '@/lib/menu';

interface Found { placeId: string; name: string; address: string }

export default function GoogleReviews() {
  const load = useReviewConfig();
  const { ask, toast } = useFeedback();
  const [busy, setBusy] = useState('');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const g = load.data?.google;
  const places = load.data?.places;
  const locations = g?.summary?.locations ?? [];
  const at = g?.summary?.locationId ? String(g.summary.locationId) : null;

  async function run<T>(what: string, path: string, json: object, said: (r: T) => string | null) {
    setBusy(what);
    try {
      const text = said(await api<T>(path, { json }));
      if (text) { toast(text); await load.reload(); }
    } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(''); }
  }
  const unlink = async () => {
    if ((await ask({ title: 'Disconnect this Google account?', body: 'Flavrly stops loading reviews and posting replies until a Google account is connected again.', yes: 'Disconnect', no: 'Keep it', danger: true })) !== null)
      await run('unlink', '/api/admin/reviews/disconnect', {}, () => 'Google account disconnected');
  };
  const leave = async () => {
    if ((await ask({ title: 'Disconnect your Google listing?', body: `The Google reviews loaded from ${places?.name || 'your Google listing'} disappear from Flavrly. They stay on Google.`, yes: 'Disconnect', no: 'Keep it', danger: true })) !== null)
      await run('leave', '/api/admin/reviews/places/disconnect', {}, () => 'Disconnected');
  };

  return (
    <Screen title="Google connection" back load={load}>
      {g && (
        <>
          <Card>
            <Txt v="heading">Google Business Profile</Txt>
            <Badge {...STATUS[g.status]} />
            <Txt color="muted">Your reviews are loaded from here, and replies are posted here.</Txt>
            {g.status === 'CONNECTED' ? (
              <>
                {locations.length > 1
                  ? <Pick label="Which place is this restaurant?" value={at} options={locations.map((l) => ({ id: l.id, label: l.title, raw: true }))} disabled={!!busy} onChange={(locationId) => void run('place', '/api/admin/integrations/google-business/select-location', { locationId }, () => 'Saved')} />
                  : at ? <Row raw icon="location-outline" title={locations[0]?.title ?? at} /> : <Txt color="muted">This Google account has no verified place yet.</Txt>}
                <Button kind="plain" icon="unlink-outline" title="Disconnect" busy={busy === 'unlink'} onPress={() => void unlink()} />
              </>
            ) : <Note tone="info">{load.data?.googleConfigured === false ? 'Google Business Profile is not set up on Flavrly yet.' : 'The app cannot connect a Google account yet. You can load your reviews below without one.'}</Note>}
          </Card>
          <Card>
            <Txt v="heading">Google listing</Txt>
            <Badge {...STATUS[places?.connected ? 'CONNECTED' : 'DISCONNECTED']} />
            <Txt color="muted">Shows your newest Google reviews at once. Replying needs the Business Profile above.</Txt>
            {places?.connected ? (
              <>
                <Row raw icon="storefront-outline" title={places.name || 'Your Google listing'} />
                <Button kind="soft" icon="refresh" title="Load new reviews" busy={busy === 'sync'} disabled={!!busy} onPress={() => void run<{ synced: number; created: number }>('sync', '/api/admin/reviews/places/sync', {}, (r) => `${r.synced} loaded, ${r.created} new`)} />
                <Button kind="plain" icon="unlink-outline" title="Disconnect" busy={busy === 'leave'} disabled={!!busy} onPress={() => void leave()} />
              </>
            ) : !places?.configured ? <Note tone="info">This is not switched on for Flavrly yet.</Note> : (
              <>
                <Field label="Name and area of your restaurant" value={query} maxLength={100} returnKeyType="search" onChangeText={setQuery} />
                <Button kind="soft" icon="search" title="Search on Google" busy={busy === 'search'} disabled={!!busy || query.trim().length < 2} onPress={() => void run<{ candidates?: Found[] }>('search', '/api/admin/reviews/places/search', { query: query.trim() }, (r) => { setFound(r.candidates ?? []); return null; })} />
                {found?.length === 0 && <Txt color="muted">Nothing found. Try the name with the area or city.</Txt>}
                {found?.map((p) => <Row key={p.placeId} raw icon="storefront-outline" title={p.name} sub={p.address} onPress={busy ? undefined : () => void run<{ synced: number; fetchFailed?: boolean }>('connect', '/api/admin/reviews/places/connect', { placeId: p.placeId, name: p.name }, (r) => { setFound(null); setQuery(''); return r.fetchFailed ? 'Connected. The reviews could not be loaded yet.' : `Connected. ${r.synced} reviews loaded.`; })} />)}
              </>
            )}
          </Card>
        </>
      )}
    </Screen>
  );
}
