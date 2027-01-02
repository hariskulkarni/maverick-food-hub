/** One picture of the restaurant: the logo, the wide photo, or the licence. The square one of the menu is components/menu/photo-field. */
import { useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Progress } from '@/components/menu/photo-field';
import { Button, Sheet, Txt, useFeedback } from '@/components/ui';
import { picture, saidBy, uploadPhoto, type Photo } from '@/lib/menu';
import { radius, space, useTheme } from '@/lib/theme';

/** A licence must stay readable, a wide photo fills a large screen. */
const MAX_SIDE = 2000;

export function PictureField({ label, hint, value, folder, aspect, onChange, onBusy }: {
  label: string; hint?: string; value: string; folder: string; /** Cut to this shape; null keeps the whole picture. */ aspect: [number, number] | null; onChange: (url: string) => void; onBusy: (busy: boolean) => void;
}) {
  const { c } = useTheme();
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
      if (from === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        toast('Allow the camera for Flavrly Admin in the phone settings, or choose a photo from the gallery.', 'danger');
        return;
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, ...(aspect ? { allowsEditing: true, aspect } : {}) };
      const r = from === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      const a = r.canceled ? undefined : r.assets[0];
      if (!a) return;
      const photo = ImageManipulator.manipulate(a.uri);
      if (Math.max(a.width, a.height) > MAX_SIDE) photo.resize(a.width >= a.height ? { width: MAX_SIDE } : { height: MAX_SIDE });
      // PNG keeps the see-through parts of a logo.
      const png = a.mimeType === 'image/png' && aspect?.[0] === aspect?.[1] && !!aspect;
      const { uri } = await (await photo.renderAsync()).saveAsync({ compress: 0.85, format: png ? SaveFormat.PNG : SaveFormat.JPEG });
      await send(png ? { uri, name: 'photo.png', type: 'image/png' } : { uri, name: 'photo.jpg', type: 'image/jpeg' });
    } catch { toast('This photo could not be opened. Choose another one.', 'danger'); }
  }

  const shown = waiting?.uri ?? value;
  const square = aspect?.[0] === aspect?.[1] && !!aspect;
  return (
    <View style={{ gap: space.sm }}>
      <Txt v="small">{label}</Txt>
      {shown ? <Image source={picture(shown)} accessibilityLabel={label} contentFit="contain" transition={120} style={{ borderRadius: radius.md, backgroundColor: c.sunken, aspectRatio: aspect ? aspect[0] / aspect[1] : 4 / 3, ...(square ? { width: 128 } : { width: '100%' }) }} /> : null}
      {part !== null ? <Progress part={part} label={`Uploading ${Math.round(part * 100)}%`} /> : waiting ? (
        <>
          <Txt v="small" color="danger">This photo is not uploaded yet.</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button small title="Try again" icon="refresh" onPress={() => void send(waiting)} style={{ minHeight: 48, flexGrow: 1 }} />
            <Button small kind="plain" title="Leave it out" onPress={() => setWaiting(null)} style={{ minHeight: 48, flexGrow: 1 }} />
          </View>
        </>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button small kind="soft" icon="camera-outline" title={value ? 'Change photo' : 'Add a photo'} onPress={() => setOpen(true)} style={{ minHeight: 48, flexGrow: 1 }} />
          {value ? <Button small kind="plain" title="Remove photo" onPress={() => onChange('')} style={{ minHeight: 48, flexGrow: 1 }} /> : null}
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
