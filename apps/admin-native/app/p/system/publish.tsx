import { useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Segments, useUnsaved } from '@/components/menu/parts';
import { Progress } from '@/components/menu/photo-field';
import { useSteps } from '@/components/people/parts';
import { APK, bytes, MAX_APK, NEW_RELEASE, releaseBody, releaseErrors, type ReleaseForm } from '@/components/system/rules';
import { Button, Card, Field, Screen, Toggle, Txt } from '@/components/ui';
import { api, API_BASE, ApiError, USER_AGENT } from '@/lib/api';
import { useLoad } from '@/lib/use-load';
import type { Release } from './releases';

interface Picked { uri: string; name: string; size: number }
interface Uploaded { uploadToken: string; sha256: string }
const PATH = '/api/platform/app-releases';
/** The picker leaves a copy of up to 200 MB in the cache of the app. */
const forget = (f: Picked | null) => { try { if (f) new File(f.uri).delete(); } catch { /* already gone */ } };

/** The file goes as it is, not as a form: the server writes it straight to its storage. */
function upload(file: Picked, onProgress: (part: number) => void, keep: (x: XMLHttpRequest) => void): Promise<Uploaded> {
  return new Promise((done, fail) => {
    const x = new XMLHttpRequest();
    keep(x);
    x.open('POST', `${API_BASE}${PATH}/upload`);
    x.withCredentials = true;
    x.setRequestHeader('Accept', 'application/json');
    x.setRequestHeader('Content-Type', APK);
    x.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    x.setRequestHeader('User-Agent', USER_AGENT);
    x.upload.onprogress = (e) => { if (e.lengthComputable && e.total > 0) onProgress(Math.min(1, e.loaded / e.total)); };
    x.onabort = () => fail(new ApiError(0, 'The upload was stopped.', 'stopped'));
    x.onerror = () => fail(new ApiError(0, 'The upload broke off. Check the internet and try again.', 'broken'));
    x.onload = () => {
      let body: Partial<Uploaded> & { error?: string } = {};
      try { body = JSON.parse(x.responseText); } catch { /* not JSON */ }
      if (x.status < 300 && body.uploadToken) done(body as Uploaded);
      else fail(new ApiError(x.status, body.error ?? (x.status === 413 ? 'The APK is too large for the server. The most is 200 MB.' : x.status === 401 ? 'Your session is over. Sign in again.' : 'The APK could not be uploaded.')));
    };
    x.send({ uri: file.uri } as unknown as Blob);
  });
}

export default function Publish() {
  const router = useRouter();
  const app = useLocalSearchParams<{ app?: string }>().app === 'admin' ? 'admin' : 'rider';
  const load = useLoad<{ releases: Release[] }>(`${PATH}?app=${app}`);
  const { busy, guard, toast } = useSteps();
  const [f, setF] = useState<ReleaseForm>(NEW_RELEASE);
  const [file, setFile] = useState<Picked | null>(null);
  const [sent, setSent] = useState<Uploaded | null>(null);
  const [part, setPart] = useState<number | null>(null);
  const [tried, setTried] = useState(false);
  const request = useRef<XMLHttpRequest | null>(null);
  const copy = useRef<Picked | null>(null);
  const leave = useUnsaved(f !== NEW_RELEASE || !!file);
  useEffect(() => () => { request.current?.abort(); forget(copy.current); }, []);

  const set = (x: Partial<ReleaseForm>) => setF((now) => ({ ...now, ...x }));
  const errors = releaseErrors(f, !!file);
  const show = (k: keyof typeof errors) => (tried ? errors[k] : undefined);
  const link = f.platform === 'IOS' || f.source === 'link';
  const latest = Math.max(0, ...(load.data?.releases ?? []).filter((r) => r.platform === f.platform && r.channel === f.channel).map((r) => r.versionCode));
  const name = `${f.platform === 'ANDROID' ? 'Android' : 'iOS'} ${f.channel === 'STABLE' ? 'stable' : 'beta'}`;

  const pick = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: [APK, 'application/octet-stream'], copyToCacheDirectory: true }).catch(() => null);
    if (!r) return toast('The file could not be opened.', 'danger');
    const a = r.canceled ? null : r.assets[0];
    if (!a) return;
    const next = { uri: a.uri, name: a.name, size: a.size ?? new File(a.uri).size ?? 0 };
    const wrong = !a.name.toLowerCase().endsWith('.apk') ? 'Choose a file that ends in .apk.' : next.size > MAX_APK ? 'The APK is larger than 200 MB.' : null;
    if (wrong) { forget(next); return toast(wrong, 'danger'); }
    forget(copy.current);
    copy.current = next;
    setFile(next);
    setSent(null);
  };
  const publish = async () => {
    setTried(true);
    if (Object.keys(errors).length) return toast('Look at the marked fields', 'danger');
    const done = await guard('publish', {
      title: `Publish ${f.versionName.trim()} (${f.versionCode})?`, yes: 'Publish',
      body: f.activate ? `It becomes the live ${name} release of the ${app === 'admin' ? 'admin' : 'rider'} app at once.${Number(f.minSupported) ? ` Every installed app older than ${f.minSupported} must update first.` : ''}` : 'It is saved, but not live. You can make it live later.',
    }, async () => {
      let up = sent;
      if (!link && !up) {
        setPart(0);
        // Kept after a failed publish, so the file need not go up twice.
        try { up = await upload(file!, setPart, (x) => { request.current = x; }); setSent(up); } finally { setPart(null); }
      }
      await api(PATH, { json: releaseBody(app, f, up?.uploadToken ?? null), timeoutMs: 60_000 });
      toast(f.activate ? 'Published and live' : 'Published, not live yet');
    });
    if (done) leave(() => router.back());
  };

  return (
    <Screen title="Publish a release" sub={app === 'admin' ? 'Admin app' : 'Rider app'} back
      footer={part !== null
        ? <><Progress part={part} label={`Uploading ${Math.round(part * 100)}%`} /><Button kind="outline" title="Stop the upload" onPress={() => request.current?.abort()} /></>
        : <Button icon="rocket" title="Publish" busy={busy === 'publish'} onPress={() => void publish()} />}>
      <Segments label="Phone" value={f.platform} onChange={(platform) => set({ platform })} options={[{ id: 'ANDROID', label: 'Android' }, { id: 'IOS', label: 'iOS' }]} />
      <Segments label="Channel" value={f.channel} onChange={(channel) => set({ channel })} options={[{ id: 'STABLE', label: 'Stable' }, { id: 'BETA', label: 'Beta' }]} />
      {f.platform === 'ANDROID' && <Segments label="Where the file is" value={f.source} onChange={(source) => set({ source })} options={[{ id: 'upload', label: 'On this phone' }, { id: 'link', label: 'Behind a link' }]} />}
      {!link && (
        <Card tone={show('file') ? 'danger' : undefined}>
          {file ? <><Txt v="strong" translate="no">{file.name}</Txt><Txt v="small" color="muted">{bytes(file.size)}</Txt></> : <Txt color="muted">The APK file, at most 200 MB. Flavrly keeps it private and works out its SHA-256.</Txt>}
          {sent && <Txt v="small" color="success">Uploaded. Publishing is the last step.</Txt>}
          <Button kind="soft" icon="document-attach" title={file ? 'Choose another file' : 'Choose the APK file'} disabled={!!busy} onPress={() => void pick()} />
          {show('file') ? <Txt v="small" color="danger">{show('file')}</Txt> : null}
        </Card>
      )}
      <Field label="Version name" value={f.versionName} onChangeText={(versionName) => set({ versionName })} placeholder="1.3.0" maxLength={40} autoCapitalize="none" autoCorrect={false} error={show('versionName')} />
      <Field label="Version code" value={f.versionCode} onChangeText={(v) => set({ versionCode: v.replace(/\D/g, '') })} keyboardType="number-pad" maxLength={10} placeholder={String(latest + 1)} hint={latest ? `The newest one here is ${latest}` : 'The versionCode of the build'} error={show('versionCode')} />
      <Field label="Oldest version code that still works" value={f.minSupported} onChangeText={(v) => set({ minSupported: v.replace(/\D/g, '') })} keyboardType="number-pad" maxLength={10} error={show('minSupported')}
        hint={app === 'admin' ? 'Older apps must update before they can be used. 0: never.' : 'Older apps must update before they can be used. SOS always works. 0: never.'} />
      {link && <Field label="Download link" value={f.downloadUrl} onChangeText={(downloadUrl) => set({ downloadUrl })} placeholder="https://" keyboardType="url" autoCapitalize="none" autoCorrect={false} error={show('downloadUrl')} />}
      {link && <Field label="SHA-256 (optional)" value={f.sha256} onChangeText={(sha256) => set({ sha256 })} autoCapitalize="none" autoCorrect={false} error={show('sha256')} />}
      <Field label="Store link (optional)" value={f.storeUrl} onChangeText={(storeUrl) => set({ storeUrl })} placeholder="https://" keyboardType="url" autoCapitalize="none" autoCorrect={false} error={show('storeUrl')} />
      <Field label={app === 'admin' ? 'What is new (staff read this)' : 'What is new (riders read this)'} value={f.notes} onChangeText={(notes) => set({ notes })} multiline maxLength={4000} style={{ minHeight: 110, textAlignVertical: 'top' }} />
      <Toggle title="Make it live now" value={f.activate} onChange={(activate) => set({ activate })} />
    </Screen>
  );
}
