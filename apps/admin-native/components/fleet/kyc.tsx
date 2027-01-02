/** A rider's document on the screen. The bytes come with the sign-in and stay in memory: nothing is written on the phone. */
import { useCallback, useEffect, useState } from 'react';
import { Modal, ScrollView, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, IconButton, Skeleton, Tap, Txt } from '@/components/ui';
import { saidBy } from '@/components/riders/parts';
import { bytesOf } from '@/lib/menu';
import { radius, space, useTheme } from '@/lib/theme';

export interface KycDoc {
  id: string; type: string; status: string; numberLast4: string | null; fileName: string | null; fileMimeType: string | null;
  issuedOn: string | null; expiresOn: string | null; submittedAt: string; reviewedAt: string | null; reviewedBy: string | null; rejectionReason: string | null;
  rider: { id: string; vehicleType: string | null; vehicleNumber: string | null; user: { name: string | null; phone: string | null } };
  dateOfBirth?: string | null;
}

function dataUri(bytes: Uint8Array, type: string) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:${type};base64,${btoa(s)}`;
}

export function KycPicture({ id, type, label }: { id: string; type: string; label: string }) {
  const { c } = useTheme();
  const inset = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [big, setBig] = useState(false);
  const load = useCallback(async () => {
    setError('');
    try { setSrc(dataUri(await bytesOf(`/api/rider/kyc/${id}/file`), type)); } catch (e) { setError(saidBy(e)); }
  }, [id, type]);
  useEffect(() => { void load(); }, [load]);

  if (error) return <View style={{ gap: space.sm }}><Txt color="danger">The picture did not load.</Txt><Txt v="small" color="muted">{error}</Txt><Button kind="outline" icon="refresh" title="Try again" onPress={() => void load()} /></View>;
  if (!src) return <Skeleton height={240} count={1} />;
  const picture = (w: number, h: number) => <Image source={{ uri: src }} cachePolicy="none" contentFit="contain" onError={() => setError('The file could not be shown.')} accessibilityLabel={label} style={{ width: w, height: h }} />;
  return (
    <>
      <Tap onPress={() => setBig(true)} accessibilityLabel={label} accessibilityHint="Opens the picture large" style={{ borderRadius: radius.md, overflow: 'hidden', backgroundColor: c.sunken, alignItems: 'center' }}>
        {picture(width - space.lg * 2, 260)}
      </Tap>
      <Modal visible={big} animationType="fade" onRequestClose={() => setBig(false)} statusBarTranslucent navigationBarTranslucent>
        <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: inset.top, paddingBottom: inset.bottom }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <IconButton icon="close" label="Close the picture" onPress={() => setBig(false)} />
            <Txt v="small" color="muted" style={{ flex: 1 }}>Slide to see every part.</Txt>
          </View>
          {/* Twice the width of the screen, so small print can be read. */}
          <ScrollView><ScrollView horizontal>{picture(width * 2, (height - inset.top - inset.bottom - 60) * 1.5)}</ScrollView></ScrollView>
        </View>
      </Modal>
    </>
  );
}
