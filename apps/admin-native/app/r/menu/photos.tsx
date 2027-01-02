import { useState } from 'react';
import { View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File } from 'expo-file-system';
import { useRouter } from 'expo-router';
import { Button, Card, Empty, IconButton, Screen, Txt, useFeedback } from '@/components/ui';
import { QUICK_SPACE } from '@/components/shell';
import { DishPhoto, Pick, useUnsaved } from '@/components/menu/parts';
import { Progress } from '@/components/menu/photo-field';
import { api, ApiError } from '@/lib/api';
import { MAX_PHOTO_BYTES, PHOTO_TYPES, saidBy, uploadPhoto, useMenu, type Photo as Upload } from '@/lib/menu';
import { matchPhoto } from '@/lib/menu-photo-match';
import { space, useTheme } from '@/lib/theme';

interface Photo extends Upload { key: number; itemId: string; guess?: { id: string; name: string }; url?: string; error?: string }
const NONE = 'none';
const MAX_PHOTOS = 500; // what the server takes in a day, and in one save
let lastKey = 0;
const wait = (seconds: number) => new Promise((ok) => setTimeout(ok, seconds * 1000));
const photoCount = (n: number) => `${n} ${n === 1 ? 'photo' : 'photos'}`;

/** Every photo of a folder, and of the folders in it. */
const inside = (d: Directory): File[] => d.list().flatMap((x) => (x instanceof Directory ? inside(x) : [x]));

export default function Photos() {
  const { c } = useTheme();
  const router = useRouter();
  const { toast } = useFeedback();
  const { load, menu } = useMenu();
  const dishes = menu?.dishes ?? [];
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [progress, setProgress] = useState<{ text: string; part: number } | null>(null);
  const busy = progress !== null;
  const leave = useUnsaved(photos.length > 0);

  function add(files: { uri: string; name: string; type?: string; size?: number }[]) {
    const images = files.filter((f) => !f.name.startsWith('.'));
    const good = images.filter((f) => PHOTO_TYPES.includes(f.type ?? '') && f.size !== 0 && (f.size ?? 1) <= MAX_PHOTO_BYTES).slice(0, MAX_PHOTOS - photos.length);
    if (good.length < images.length) toast(`${images.length - good.length} left out. Use JPG, PNG, WebP, GIF or AVIF photos of up to 8 MB, at most 500 at a time.`, 'info');
    setPhotos((p) => [...p, ...good.map((f) => {
      const match = matchPhoto(f.name, dishes);
      return { key: ++lastKey, uri: f.uri, name: f.name, type: f.type!, itemId: match?.sure ? match.dish.id : '', guess: match?.dish };
    })]);
  }
  async function choose() {
    // Not the gallery: Android hides the file names there, and the names do the matching.
    const r = await DocumentPicker.getDocumentAsync({ type: PHOTO_TYPES, multiple: true });
    if (!r.canceled) add(r.assets.map((a) => ({ uri: a.uri, name: a.name, type: a.mimeType, size: a.size })));
  }
  async function chooseFolder() {
    let folder: Directory;
    try { folder = await Directory.pickDirectoryAsync(); } catch { return; /* closed without a folder */ }
    try { add(inside(folder).map((f) => ({ uri: f.uri, name: f.name, type: f.type, size: f.size }))); } catch { toast('This folder could not be read. Choose the photos instead.', 'danger'); }
  }
  const set = (key: number, change: Partial<Photo>) => setPhotos((p) => p.map((x) => (x.key === key ? { ...x, ...change } : x)));

  const matched = photos.filter((p) => p.itemId);
  const guesses = photos.filter((p) => !p.itemId && p.guess);
  const twice = new Set(matched.filter((p, i) => matched.findIndex((q) => q.itemId === p.itemId) !== i).map((p) => p.itemId));
  const replacing = matched.filter((p) => dishes.find((d) => d.id === p.itemId)?.imageUrl).length;

  /** Sends one photo, waiting when the server says it is getting too many. */
  async function send(photo: Photo, text: string, done: number, total: number): Promise<string> {
    for (;;) {
      setProgress({ text, part: done / total });
      try { return await uploadPhoto({ uri: photo.uri, name: photo.name, type: photo.type }, 'menu-items', (part) => setProgress({ text, part: (done + part) / total })); } catch (e) {
        const seconds = e instanceof ApiError && e.status === 429 && e.code !== 'upload/rate_limited' ? (e.body as { retryAfter: number }).retryAfter : 0;
        if (!seconds) throw e;
        setProgress({ text: `Waiting ${seconds} seconds, then going on`, part: done / total });
        await wait(seconds);
      }
    }
  }
  async function start() {
    const done: Photo[] = [];
    try {
      for (const [i, photo] of matched.entries()) {
        try {
          const url = photo.url ?? (await send(photo, `Uploading ${i + 1} of ${matched.length}`, i, matched.length));
          set(photo.key, { url, error: undefined });
          done.push({ ...photo, url });
        } catch (e) {
          set(photo.key, { error: saidBy(e) });
          if (e instanceof ApiError && [401, 403, 429].includes(e.status)) { toast(e.message, 'danger'); break; }
        }
      }
      if (done.length === 0) return;
      setProgress({ text: 'Saving', part: 1 });
      await api('/api/admin/menu/photos', { json: { branchId: menu!.branchId, photos: done.map((p) => ({ itemId: p.itemId, url: p.url })) }, timeoutMs: 60_000 });
      toast(`Saved ${photoCount(done.length)}`);
      if (done.length === photos.length) { leave(() => router.back()); return; }
      const saved = new Set(done.map((p) => p.key));
      setPhotos((p) => p.filter((x) => !saved.has(x.key)));
      await load.reload();
    } catch (e) { toast(saidBy(e), 'danger'); } finally { setProgress(null); }
  }

  const options = [{ id: NONE, label: 'No dish, leave out' }, ...dishes.map((d) => ({ id: d.id, label: d.name, raw: true, sub: menu?.categories.find((x) => x.id === d.categoryId)?.name }))];
  return (
    <Screen title="Add many photos" back load={load} scroll={false}
      footer={photos.length > 0 ? (
        <>
          {progress && <Progress part={progress.part} label={`${progress.text}. Keep this screen open.`} />}
          <Button busy={busy} disabled={matched.length === 0 || twice.size > 0} onPress={() => void start()} title={photos.some((p) => p.error) ? `Try again: save ${photoCount(matched.length)}` : `Save ${photoCount(matched.length)}`} />
        </>
      ) : undefined}>
      <FlashList
        // Unmatched ones first: they need a choice.
        data={[...photos.filter((p) => !p.itemId), ...matched]} keyExtractor={(p) => String(p.key)} extraData={busy} contentContainerStyle={{ padding: space.lg, paddingBottom: QUICK_SPACE }}
        ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
        ListHeaderComponent={
          <View style={{ gap: space.md, paddingBottom: space.md }}>
            <Txt color="muted">Name each photo after its dish, for example Paneer Tikka.jpg, and we match them for you. Check the matches, then save.</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button kind="soft" icon="images-outline" title="Choose photos" disabled={busy} onPress={() => void choose()} style={{ flexGrow: 1 }} />
              <Button kind="outline" icon="folder-open-outline" title="Choose a folder" disabled={busy} onPress={() => void chooseFolder()} style={{ flexGrow: 1 }} />
            </View>
            {photos.length > 0 && <Txt>{`${matched.length} matched, ${photos.length - matched.length} without a dish.`}</Txt>}
            {replacing > 0 && <Txt v="small" color="warning">{`${replacing} will replace a photo you have now.`}</Txt>}
            {guesses.length > 1 && <Button kind="outline" disabled={busy} title={`Yes to all ${guesses.length} suggestions`} onPress={() => setPhotos((x) => x.map((p) => (p.itemId || !p.guess ? p : { ...p, itemId: p.guess.id })))} />}
          </View>
        }
        ListEmptyComponent={<Empty icon="images-outline" title="No photos chosen yet" body="Photos of up to 8 MB each, at most 500 at a time." />}
        renderItem={({ item: p }) => (
          <Card style={p.error || twice.has(p.itemId) ? { borderColor: c.danger } : undefined}>
            <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
              <DishPhoto src={p.uri} />
              <Txt v="small" color="muted" translate="no" numberOfLines={2} style={{ flex: 1 }}>{p.name}</Txt>
              {!busy && <IconButton icon="close" label={`Remove ${p.name}`} onPress={() => setPhotos((x) => x.filter((y) => y.key !== p.key))} />}
            </View>
            <Pick label="Dish" disabled={busy} value={p.itemId || NONE} options={options} onChange={(v) => set(p.key, { itemId: v === NONE ? '' : v })} />
            {!p.itemId && p.guess && <Button small kind="soft" disabled={busy} title={`Is it ${p.guess.name}? Yes`} onPress={() => set(p.key, { itemId: p.guess!.id })} style={{ minHeight: 48 }} />}
            {twice.has(p.itemId) && <Txt v="small" color="danger">Two photos have this dish. Keep one.</Txt>}
            {p.error && <Txt v="small" color="danger">{p.error}</Txt>}
          </Card>
        )}
      />
    </Screen>
  );
}
