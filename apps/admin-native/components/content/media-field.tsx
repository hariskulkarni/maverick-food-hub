/** One picture or video of a page: chosen from the gallery or the camera, made smaller, sent with a progress bar. */
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Ionicons } from '@expo/vector-icons';
import { Progress } from '@/components/menu/photo-field';
import { Button, Sheet, Tap, Txt, useFeedback } from '@/components/ui';
import { picture, saidBy, uploadPhoto, type Photo } from '@/lib/menu';
import { radius, space, useTheme } from '@/lib/theme';

export type MediaFolder = 'restaurants' | 'food-licenses' | 'banners' | 'discovery' | 'seo' | 'training/hero' | 'training/lessons';
const MAX_VIDEO_MB = 50;
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime'];

async function pickPicture(from: 'camera' | 'gallery', crop: [number, number] | undefined, maxWidth: number): Promise<Photo | string | null> {
  if (from === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return 'Allow the camera for Flavrly Admin in the phone settings, or choose a photo from the gallery.';
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: !!crop, aspect: crop, quality: 1 };
  const r = from === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  const a = r.canceled ? undefined : r.assets[0];
  if (!a) return null;
  const photo = ImageManipulator.manipulate(a.uri);
  if (a.width > maxWidth) photo.resize({ width: maxWidth });
  // WebP keeps the transparent parts of a logo.
  const { uri } = await (await photo.renderAsync()).saveAsync({ compress: 0.85, format: SaveFormat.WEBP });
  return { uri, name: 'photo.webp', type: 'image/webp' };
}

async function pickVideo(): Promise<Photo | string | null> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'] });
  const a = r.canceled ? undefined : r.assets[0];
  if (!a) return null;
  const type = a.mimeType ?? 'video/mp4';
  if (!VIDEO_TYPES.includes(type)) return 'Choose an MP4, WebM or MOV video.';
  if ((a.fileSize ?? 0) > MAX_VIDEO_MB * 1024 * 1024) return `This video is larger than ${MAX_VIDEO_MB} MB.`;
  return { uri: a.uri, name: a.fileName ?? 'video.mp4', type };
}

/** `onBusy`: nothing may be saved while a file is on its way. */
export function MediaField({ label, hint, value, folder, kind = 'image', crop, ratio = 2, maxWidth = 1920, onChange, onBusy, disabled }: {
  label: string; hint?: string; value: string; folder: MediaFolder; kind?: 'image' | 'video'; /** Cut to this shape by the person. */ crop?: [number, number]; /** Shape of the box that shows it. */ ratio?: number; maxWidth?: number;
  onChange: (url: string) => void; onBusy?: (busy: boolean) => void; disabled?: boolean;
}) {
  const { c } = useTheme();
  const { toast } = useFeedback();
  const [open, setOpen] = useState(false);
  const [part, setPart] = useState<number | null>(null);
  const [waiting, setWaiting] = useState<Photo | null>(null);
  const video = kind === 'video';
  const shown = waiting?.uri ?? value;

  async function send(file: Photo) {
    setPart(0);
    onBusy?.(true);
    try {
      // The type of uploadPhoto names the two menu folders; the server takes any folder.
      onChange(await uploadPhoto(file, folder as 'categories', setPart));
      setWaiting(null);
    } catch (e) { setWaiting(file); toast(saidBy(e), 'danger'); } finally { setPart(null); onBusy?.(false); }
  }
  async function choose(from: 'camera' | 'gallery') {
    setOpen(false);
    try {
      const file = video ? await pickVideo() : await pickPicture(from, crop, maxWidth);
      if (typeof file === 'string') toast(file, 'danger'); else if (file) await send(file);
    } catch { toast(video ? 'This video cannot be read. Choose another one.' : 'This photo cannot be read. Choose another one.', 'danger'); }
  }
  const start = () => (video ? void choose('gallery') : setOpen(true));
  const box = { width: '100%', aspectRatio: ratio, maxHeight: 220, borderRadius: radius.md, backgroundColor: c.sunken, borderWidth: 1, borderColor: c.border } as const;

  return (
    <View style={{ gap: space.sm }}>
      <Txt v="small">{label}</Txt>
      {shown && !video ? <Image source={waiting ? waiting.uri : picture(value)} contentFit="contain" style={box} accessibilityLabel={label} /> : null}
      {shown && video ? (
        <Tap onPress={() => { const url = picture(value); if (url) Linking.openURL(url).catch(() => toast('No app on this phone can play it.', 'danger')); }} disabled={!value} accessibilityLabel={`${label}. Play it`} style={[box, { aspectRatio: 4, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: space.sm }]}>
          <Ionicons name="play-circle" size={28} color={c.primary} /><Txt v="strong">Play the video</Txt>
        </Tap>
      ) : null}
      {part !== null ? <Progress part={part} label={`Uploading ${Math.round(part * 100)}%`} />
        : waiting ? (
          <>
            <Txt v="small" color="danger" accessibilityLiveRegion="polite">{video ? 'This video is not uploaded yet.' : 'This photo is not uploaded yet.'}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button small icon="refresh" title="Try again" onPress={() => void send(waiting)} style={{ minHeight: 48 }} />
              <Button small kind="plain" title="Leave it out" onPress={() => setWaiting(null)} style={{ minHeight: 48 }} />
            </View>
          </>
        ) : disabled ? null : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button small kind="soft" icon={video ? 'videocam-outline' : 'image-outline'} title={video ? (value ? 'Change video' : 'Add a video') : value ? 'Change photo' : 'Add a photo'} onPress={start} style={{ minHeight: 48 }} />
            {value ? <Button small kind="plain" title={video ? 'Remove video' : 'Remove photo'} onPress={() => onChange('')} style={{ minHeight: 48 }} /> : null}
          </View>
        )}
      {hint ? <Txt v="small" color="muted">{hint}</Txt> : null}
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <Button kind="soft" icon="camera-outline" title="Take a photo" onPress={() => void choose('camera')} />
        <Button kind="outline" icon="images-outline" title="Choose from the gallery" onPress={() => void choose('gallery')} />
      </Sheet>
    </View>
  );
}
