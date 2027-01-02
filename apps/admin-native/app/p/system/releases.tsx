import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSteps, Wrap } from '@/components/people/parts';
import { bytes } from '@/components/system/rules';
import { Badge, Button, Card, Chips, Empty, Screen, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { dayClock } from '@/lib/format';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

export interface Release {
  id: string; platform: 'ANDROID' | 'IOS'; channel: 'STABLE' | 'BETA'; versionName: string; versionCode: number; minSupportedVersionCode: number; fileSize: number | null; sha256: string | null;
  releaseNotes: string | null; publishedAt: string; storeUrl: string | null; hostedFile: boolean; externalUrl: string | null; isActive: boolean; broken: boolean; downloadCount: number;
}
const PATH = '/api/platform/app-releases';

export default function Releases() {
  const router = useRouter();
  const p = useLocalSearchParams<{ app?: string }>();
  const [app, setApp] = useState<'rider' | 'admin'>(p.app === 'admin' ? 'admin' : 'rider');
  const load = useLoad<{ releases: Release[] }>(`${PATH}?app=${app}`, { everyMs: 60_000 });
  const { busy, guard, toast } = useSteps(load.reload);
  const all = load.data?.releases ?? [];
  const people = app === 'admin' ? 'Staff' : 'Riders';
  const groups = [...new Set(all.map((r) => `${r.platform}-${r.channel}`))].map((key) => ({ key, rows: all.filter((r) => `${r.platform}-${r.channel}` === key) }));
  const post = (key: string, path: string, json: object, q: { title: string; body: string; yes: string; danger?: boolean }, done: string) =>
    guard(key, q, async () => { await api(`${PATH}/${path}`, { json }); toast(done); });

  return (
    <Screen title="App releases" back load={load}
      top={<Chips value={app} onChange={setApp} items={[{ id: 'rider', label: 'Rider app' }, { id: 'admin', label: 'Admin app' }]} />}
      footer={<Button icon="rocket" title="Publish a release" disabled={!!busy} onPress={() => router.push({ pathname: '/p/system/publish', params: { app } })} />}>
      <Txt color="muted">{app === 'admin' ? 'Signed-in staff download the live stable Android release. The installed app offers it as an update.' : 'Riders download the live stable Android release. The installed app compares itself with it and offers the update.'}</Txt>
      {all.length === 0 && <Empty icon="cloud-upload-outline" title="No releases yet" body={`${people} cannot download the app until the first one is published.`} />}
      {groups.map(({ key, rows }) => {
        const live = rows.find((r) => r.isActive);
        const { platform, channel } = rows[0]!;
        const before = live && rows.filter((r) => r.versionCode < live.versionCode).sort((a, b) => b.versionCode - a.versionCode)[0];
        const name = `${platform === 'ANDROID' ? 'Android' : 'iOS'} ${channel === 'STABLE' ? 'stable' : 'beta'}`;
        return (
          <View key={key} style={{ gap: space.md }}>
            <Txt v="heading" accessibilityRole="header">{name}</Txt>
            {live?.broken ? <Card tone="danger"><Txt v="strong" color="danger">{`${people} cannot download the app. Publish it again with the APK file.`}</Txt></Card>
              : !live ? <Card tone="warning"><Txt>No release is live here, so nobody can download it.</Txt></Card> : null}
            {live && before && (
              <Button kind="outline" icon="arrow-undo" title="Go back to the release before" busy={busy === key} disabled={!!busy}
                onPress={() => void post(key, `${before.id}/activate`, {}, { title: `Go back from ${live.versionName} to ${before.versionName}?`, body: `${people} then download the older ${name} build.`, yes: 'Go back', danger: true }, 'The older release is live')} />
            )}
            {rows.map((r) => (
              <Card key={r.id} tone={r.broken ? 'danger' : r.isActive ? 'success' : undefined}>
                <Txt v="heading" num>{`${r.versionName} (${r.versionCode})`}</Txt>
                <Wrap>
                  <Badge text={r.broken ? 'Download broken' : r.isActive ? 'Live' : 'Not live'} tone={r.broken ? 'danger' : r.isActive ? 'success' : 'neutral'} icon={r.broken ? 'alert-circle' : r.isActive ? 'checkmark-circle' : 'pause-circle'} />
                  <Badge text={r.hostedFile ? 'File on Flavrly' : 'Link to another place'} />
                </Wrap>
                <Txt v="small" color="muted">{dayClock(r.publishedAt)}</Txt>
                <Txt v="small" color="muted">{`${bytes(r.fileSize)}, ${r.downloadCount} downloads`}</Txt>
                <Txt v="small" color="muted">{r.minSupportedVersionCode ? `Older than ${r.minSupportedVersionCode} must update` : 'Nobody is forced to update'}</Txt>
                {r.releaseNotes ? <Txt translate="no">{r.releaseNotes}</Txt> : null}
                {[r.externalUrl, r.storeUrl].map((url) => (url ? <Txt key={url} v="small" color="muted" translate="no" selectable>{url}</Txt> : null))}
                {r.sha256 ? <Txt v="small" color="muted" translate="no" selectable>{`SHA-256 ${r.sha256}`}</Txt> : null}
                {r.isActive
                  ? <Button kind="outline" icon="power" title="Take it offline" busy={busy === r.id} disabled={!!busy} onPress={() => void post(r.id, `${r.id}/deactivate`, {}, { title: `Take ${r.versionName} offline?`, body: `${people} cannot download any ${name} build until another one is made live.`, yes: 'Take it offline', danger: true }, 'It is offline')} />
                  : <Button kind="soft" icon="checkmark" title="Make it live" busy={busy === r.id} disabled={!!busy} onPress={() => void post(r.id, `${r.id}/activate`, {}, { title: `Make ${r.versionName} the live ${name} release?`, body: `${people} then download this build.`, yes: 'Make it live' }, 'It is live')} />}
              </Card>
            ))}
          </View>
        );
      })}
    </Screen>
  );
}
