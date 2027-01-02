import { Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Button, Screen, useFeedback } from '@/components/ui';
import { useRun } from '@/components/coupons/parts';
import { posterHtml, posterWords, type Poster } from '@/lib/coupons';
import { t } from '@/lib/i18n';
import { radius, space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

/** The picture of a sheet of paper: black on white in the dark theme too. */
const INK = '#000000';
const GREY = '#555555';
const PAPER = '#ffffff';
const A4 = { width: 595, height: 842 };
const line = (fontSize: number, bold = false, color = INK) => ({ fontSize, lineHeight: fontSize * 1.35, color, textAlign: 'center', fontFamily: bold ? 'PlusJakartaSans_700Bold' : 'PlusJakartaSans_400Regular' }) as const;

export default function CampaignPoster() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad<Poster>(`/api/app/admin/coupons/campaigns/${id}/poster`);
  const { toast } = useFeedback();
  const { busy, run } = useRun();
  const p = load.data;
  const w = p && posterWords(p);

  const go = (share: boolean) => run(share ? 'share' : 'print', async () => {
    const page = { html: posterHtml(p!, t), ...A4 };
    try {
      if (!share) return await Print.printAsync(page);
      const made = new File((await Print.printToFileAsync(page)).uri);
      const named = new File(Paths.cache, `flavrly-poster-${p!.code}.pdf`);
      await made.move(named, { overwrite: true });
      await Sharing.shareAsync(named.uri, { mimeType: 'application/pdf', dialogTitle: p!.name });
    } catch { toast('The phone could not make the poster. Try again.', 'danger'); }
  });

  return (
    <Screen title="QR poster" back load={load} footer={p && (
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button kind="outline" icon="share-social-outline" title="Share PDF" style={{ flex: 1 }} busy={busy === 'share'} disabled={!!busy} onPress={() => void go(true)} />
        <Button icon="print-outline" title="Print" style={{ flex: 1 }} busy={busy === 'print'} disabled={!!busy} onPress={() => void go(false)} />
      </View>
    )}>
      {p && w && (
        <View style={{ backgroundColor: PAPER, borderRadius: radius.sm, padding: space.xl, gap: space.md, alignItems: 'center', elevation: 3 }}>
          <Text translate="no" style={line(13, false, GREY)}>{p.restaurantName}</Text>
          <Text translate="no" accessibilityRole="header" style={line(26, true)}>{p.name}</Text>
          <Text style={line(17, true)}>{w.headline}</Text>
          <Image source={p.qr} accessibilityLabel={`QR code for ${p.code}`} style={{ width: '70%', aspectRatio: 1 }} contentFit="contain" />
          <Text translate="no" selectable style={line(11, false, GREY)}>{p.url}</Text>
          <Text style={line(12, false, GREY)}>Coupon code</Text>
          <View style={{ borderWidth: 2, borderStyle: 'dashed', borderColor: INK, borderRadius: radius.sm, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
            <Text translate="no" selectable adjustsFontSizeToFit numberOfLines={1} style={{ ...line(28, true), letterSpacing: 2 }}>{p.code}</Text>
          </View>
          <Text style={line(14)}>{w.how}</Text>
          <View>{w.small.map((x) => <Text key={x} style={line(11, false, GREY)}>{x}</Text>)}</View>
          <Text translate="no" style={line(12)}>{`${p.brand} · ${p.site}`}</Text>
        </View>
      )}
    </Screen>
  );
}
