import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Badge, Button, Card, Empty, Screen, Txt, useFeedback } from '@/components/ui';
import { Pick } from '@/components/menu/parts';
import { AreaMap } from '@/components/settings/area-map';
import { shapeOf, shareText, zonesPath } from '@/components/settings/zones';
import { feeText, zonesToGeoJson, type ZoneRow } from '@/lib/settings-rules';
import { useSettings } from '@/lib/settings';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

const KIND = { POLYGON: 'Drawn area', CIRCLE: 'Circle', PINCODE: 'PIN codes' } as const;

export default function Zones() {
  const { branch: asked } = useLocalSearchParams<{ branch?: string }>();
  const settings = useSettings();
  const router = useRouter();
  const { toast } = useFeedback();
  const [chosen, setChosen] = useState(asked);
  const branches = settings.data?.branches ?? [];
  const branch = branches.find((b) => b.id === chosen) ?? branches[0];
  const load = useLoad<{ zones: ZoneRow[] }>(branch ? zonesPath(branch.id) : null);
  const zones = load.data?.zones ?? [];
  const pin = branch?.latitude != null && branch.longitude != null ? { lat: branch.latitude, lng: branch.longitude } : null;
  const shapes = zones.flatMap((z) => shapeOf(z, z.isActive ? 'other' : 'off'));
  const file = zonesToGeoJson(zones);

  async function share() {
    try {
      await shareText(`flavrly-delivery-zones-${branch!.name.replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').toLowerCase()}.geojson`, JSON.stringify(file, null, 2), 'application/geo+json');
    } catch { toast('The file could not be made. Try again.', 'danger'); }
  }

  if (settings.data && !branch) {
    return <Screen title="Delivery zones" back><Empty icon="business-outline" title="Add a branch first" body="A delivery zone belongs to a branch." action={<Button title="Add a branch" onPress={() => router.push('/r/settings/new-branch' as never)} />} /></Screen>;
  }
  return (
    <Screen title="Delivery zones" back load={settings.data ? load : settings}
      footer={branch && <Button icon="add" title="Add a zone" onPress={() => router.push(`/r/settings/zone?branch=${branch.id}` as never)} />}>
      {branch && (
        <>
          {branches.length > 1 && <Pick label="Branch" value={branch.id} options={branches.map((b) => ({ id: b.id, label: b.name, raw: true }))} onChange={setChosen} />}
          {(pin || shapes.length > 0) && <AreaMap key={branch.id} height={280} pin={pin} shapes={shapes} fit={zones.map((z) => z.id).join()} />}
          {zones.length === 0 && <Empty icon="map-outline" title="No delivery zones yet" body="Without zones, delivery uses the distance and the charge in the branch settings. Add a zone for exact areas and charges." />}
          {zones.map((z) => (
            <Card key={z.id} onPress={() => router.push(`/r/settings/zone?branch=${branch.id}&id=${z.id}` as never)} label={`Change the zone ${z.name}`}>
              <Txt v="heading" translate="no">{z.name}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Badge text={z.isActive ? 'On' : 'Off'} tone={z.isActive ? 'success' : 'neutral'} icon={z.isActive ? 'checkmark-circle' : 'pause-circle'} />
                <Badge text={KIND[z.type]} />
                {z.isDefault && <Badge text="For every other address" tone="warning" />}
              </View>
              <Txt v="small" num>{`Delivery: ${feeText(z)}`}</Txt>
              <Txt v="small" color="muted" num>{`${z.minOrder != null ? `Smallest order ₹${Number(z.minOrder)}` : 'No smallest order'} · Order number ${z.priority}`}</Txt>
            </Card>
          ))}
          {zones.length > 1 && <Txt v="small" color="muted">Where zones overlap, the one with the lowest order number counts.</Txt>}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button kind="outline" icon="cloud-upload-outline" title="Load areas from a file" style={{ flexGrow: 1 }} onPress={() => router.push(`/r/settings/zones-import?branch=${branch.id}` as never)} />
            {file.features.length > 0 && <Button kind="outline" icon="share-outline" title="Share the areas as a file" style={{ flexGrow: 1 }} onPress={() => void share()} />}
          </View>
        </>
      )}
    </Screen>
  );
}
