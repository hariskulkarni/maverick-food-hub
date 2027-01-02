/** One photo: from the camera or the gallery, cropped, made smaller, sent with a progress bar. */
import { useState } from 'react';
import { View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Button, Sheet, Tap, Txt, useFeedback } from '@/components/ui';
import { saidBy, uploadPhoto, type Photo } from '@/lib/menu';
import { radius, space, useTheme } from '@/lib/theme';
import { DishPhoto } from './parts';

type Toast = ReturnType<typeof useFeedback>['toast'];

/** Sharp on every screen of the website, and well below the server's 8 MB. */
const MAX_SIDE = 1600;

/** Cropped by the person, saved again as a smaller file by the picker. Null when nothing was chosen. */
async function takePhoto(from: 'camera' | 'gallery', toast: Toast): Promise<Photo | null> {
  if (from === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
    toast('Allow the camera for Flavrly Admin in the phone settings, or choose a photo from the gallery.', 'danger');
    return null;
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 };
  const r = from === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  const a = r.canceled ? undefined : r.assets[0];
  if (!a) return null;
  try {
    const photo = ImageManipulator.manipulate(a.uri);
    if (a.width > MAX_SIDE) photo.resize({ width: MAX_SIDE });
    const { uri } = await (await photo.renderAsync()).saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
    return { uri, name: 'photo.jpg', type: 'image/jpeg' };
  } catch {
    toast('This photo cannot be read. Choose another one.', 'danger');
    return null;
  }
}

export function Progress({ part, label }: { part: number; label: string }) {
  const { c } = useTheme();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: Math.round(part * 100) }} style={{ gap: 4 }}>
      <Txt v="small" color="muted">{label}</Txt>
      <View style={{ height: 6, borderRadius: radius.pill, backgroundColor: c.sunken, overflow: 'hidden' }}><View style={{ height: 6, width: `${Math.round(part * 100)}%`, backgroundColor: c.primary }} /></View>
    </View>
  );
}

export function PhotoField({ value, folder, onChange, onBusy }: { value: string; folder: 'menu-items' | 'categories'; onChange: (url: string) => void; onBusy: (busy: boolean) => void }) {
  const { toast } = useFeedback();
  const [open, setOpen] = useState(false);
  const [part, setPart] = useState<number | null>(null);
  const [waiting, setWaiting] = useState<Photo | null>(null);

  async function send(photo: Photo) {
    setPart(0);
    onBusy(true);
    try {
      onChange(await uploadPhoto(photo, folder, setPart));
      setWaiting(null);
    } catch (e) {
      setWaiting(photo);
      toast(saidBy(e), 'danger');
    } finally { setPart(null); onBusy(false); }
  }
  async function choose(from: 'camera' | 'gallery') {
    setOpen(false);
    try {
      const photo = await takePhoto(from, toast);
      if (photo) await send(photo);
    } catch { toast('This photo could not be opened. Choose another one.', 'danger'); }
  }

  return (
    <View style={{ flexDirection: 'row', gap: space.lg, alignItems: 'center' }}>
      <Tap onPress={() => setOpen(true)} disabled={part !== null} accessibilityLabel={value ? 'Photo. Change it' : 'No photo. Add one'} style={{ borderRadius: radius.md }}><DishPhoto src={waiting?.uri ?? value} size={112} /></Tap>
      <View style={{ flex: 1, gap: space.sm }}>
        {part !== null ? <Progress part={part} label={`Uploading ${Math.round(part * 100)}%`} />
          : waiting ? (
            <>
              <Txt v="small" color="danger">This photo is not uploaded yet.</Txt>
              <Button small title="Try again" icon="refresh" onPress={() => void send(waiting)} style={{ minHeight: 48 }} />
              <Button small kind="plain" title="Leave it out" onPress={() => setWaiting(null)} style={{ minHeight: 48 }} />
            </>
          ) : (
            <>
              <Button small kind="soft" icon="camera-outline" title={value ? 'Change photo' : 'Add a photo'} onPress={() => setOpen(true)} style={{ minHeight: 48 }} />
              {value ? <Button small kind="plain" title="Remove photo" onPress={() => onChange('')} style={{ minHeight: 48 }} /> : <Txt v="small" color="muted">A bright photo from above looks best.</Txt>}
            </>
          )}
      </View>
      <Sheet open={open} onClose={() => setOpen(false)} title="Photo">
        <Button kind="soft" icon="camera-outline" title="Take a photo" onPress={() => void choose('camera')} />
        <Button kind="outline" icon="images-outline" title="Choose from the gallery" onPress={() => void choose('gallery')} />
      </Sheet>
    </View>
  );
}
