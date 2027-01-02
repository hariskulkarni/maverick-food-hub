/** A card with a QR code: shown as it will look, printed, or shared as a PDF or picture. */
import { useState } from 'react';
import { View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Button, Chips, Txt } from '@/components/ui';
import { posterPage, SIZES, type Poster, type Size } from '@/lib/guests-poster';
import { radius, space } from '@/lib/theme';

export function PosterCard({ poster, file }: { poster: Poster; /** Name of a shared file, without its ending. */ file: string }) {
  const [size, setSize] = useState<Size>('tent');
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [w, h] = SIZES[size].mm;

  async function run(what: 'print' | 'pdf' | 'png') {
    setBusy(what);
    setFailed(false);
    try {
      if (what === 'print') await Print.printAsync(posterPage(poster, size));
      else if (what === 'pdf') await Sharing.shareAsync((await Print.printToFileAsync(posterPage(poster, size))).uri, { mimeType: 'application/pdf' });
      else {
        const png = new File(Paths.cache, `${file}.png`);
        png.create({ overwrite: true });
        png.write(poster.png.slice(poster.png.indexOf(',') + 1), { encoding: 'base64' });
        await Sharing.shareAsync(png.uri, { mimeType: 'image/png' });
      }
    } catch { setFailed(true); } finally { setBusy(null); }
  }

  return (
    <>
      <View style={{ marginHorizontal: -space.lg }}><Chips value={size} onChange={setSize} items={(Object.keys(SIZES) as Size[]).map((id) => ({ id, label: SIZES[id].label }))} /></View>
      {/* Paper is white in the dark look too. */}
      <View accessible accessibilityLabel={`Card for ${poster.name}: ${poster.title}`} style={{ alignSelf: 'center', width: '82%', maxWidth: 340, aspectRatio: w / h, backgroundColor: '#fff', borderRadius: radius.sm, borderWidth: 1, borderColor: '#ddd', padding: space.md, alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ alignItems: 'center', gap: 2 }}>
          {poster.logo ? <Image source={poster.logo} style={{ width: 32, height: 32, borderRadius: 6 }} contentFit="cover" /> : null}
          <Txt v="small" translate="no" numberOfLines={1} maxFontSizeMultiplier={1} style={{ color: '#555', fontSize: 11 }}>{poster.name.toUpperCase()}</Txt>
          <Txt v="heading" translate="no" maxFontSizeMultiplier={1} style={{ color: '#111', textAlign: 'center' }}>{poster.title}</Txt>
          <Txt v="small" translate="no" maxFontSizeMultiplier={1} style={{ color: '#333', textAlign: 'center', fontSize: 11, lineHeight: 15 }}>{poster.body}</Txt>
        </View>
        <Image source={poster.png} style={{ width: '56%', aspectRatio: 1 }} />
        <Txt v="small" translate="no" maxFontSizeMultiplier={1} style={{ color: '#444', textAlign: 'center', fontSize: 10, lineHeight: 14 }}>{poster.footer}</Txt>
      </View>
      {failed && <Txt v="small" color="danger" accessibilityLiveRegion="polite">The phone could not do this. Try again.</Txt>}
      <Button icon="print-outline" title="Print" busy={busy === 'print'} disabled={!!busy} onPress={() => void run('print')} />
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button kind="outline" icon="document-outline" title="Share PDF" style={{ flex: 1 }} busy={busy === 'pdf'} disabled={!!busy} onPress={() => void run('pdf')} />
        <Button kind="outline" icon="qr-code-outline" title="Share QR" style={{ flex: 1 }} busy={busy === 'png'} disabled={!!busy} onPress={() => void run('png')} />
      </View>
    </>
  );
}
