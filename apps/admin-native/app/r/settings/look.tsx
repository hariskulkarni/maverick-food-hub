import { View } from 'react-native';
import { Image } from 'expo-image';
import { Button, Card, Field, Screen, Txt } from '@/components/ui';
import { Pick } from '@/components/menu/parts';
import { useEdit, useSave } from '@/components/settings/form';
import { picture } from '@/lib/menu';
import { HEX, numberProblem } from '@/lib/settings-rules';
import { saveStorefront, useSettings } from '@/lib/settings';
import { radius, space, useTheme } from '@/lib/theme';
import { typedWhole } from '@/lib/menu-rules';

const FIT = { contain: 'contain', cover: 'cover', 'scale-down': 'scale-down', none: 'none' } as const;

export default function Look() {
  const load = useSettings();
  const { c } = useTheme();
  const s = load.data?.storefront;
  const { v, changed, dirty, set } = useEdit(s && {
    width: s.hero.width, height: s.hero.height, imageFit: s.hero.imageFit, imagePosition: s.hero.imagePosition,
    fit: s.branding.logoDisplay.fit, shape: s.branding.logoDisplay.shape, padding: String(s.branding.logoDisplay.padding), background: s.branding.logoDisplay.background,
  });
  const { busy, save } = useSave(dirty);
  const badPadding = v ? numberProblem(v.padding, 0, 24, true) : null;
  const badColour = v && !HEX.test(v.background) ? 'Six letters or digits after a #.' : null;
  const go = () => {
    const { width, height, imageFit, imagePosition, padding, ...logo } = changed;
    const hero = { width, height, imageFit, imagePosition };
    return save(() => saveStorefront((now) => ({
      ...now, hero: { ...now.hero, ...JSON.parse(JSON.stringify(hero)) },
      branding: { ...now.branding, logoDisplay: { ...now.branding.logoDisplay, ...logo, ...(padding === undefined ? {} : { padding: Number(padding) }) } },
    })), 'The look of your page is saved');
  };
  const choices = load.data?.choices;
  const logo = load.data?.restaurant.logoUrl;

  return (
    <Screen title="Top photo and logo style" back load={load} footer={<Button title="Save" busy={busy} disabled={!dirty || !!badPadding || !!badColour} onPress={() => void go()} />}>
      {v && choices && (
        <>
          <Card style={{ gap: space.lg }}>
            <Txt v="heading">Large photo on top</Txt>
            <Pick label="Width" value={v.width} options={choices.heroWidth} onChange={(width) => set({ width })} />
            <Pick label="Height" value={v.height} options={choices.heroHeight} onChange={(height) => set({ height })} />
            <Pick label="How the photo fills its place" value={v.imageFit} options={choices.heroFit} onChange={(imageFit) => set({ imageFit })} />
            <Pick label="Part of the photo to keep in view" value={v.imagePosition} options={choices.heroPosition} onChange={(imagePosition) => set({ imagePosition })} />
          </Card>
          <Card style={{ gap: space.lg }}>
            <Txt v="heading">Logo</Txt>
            {logo ? (
              <View style={{ alignItems: 'center', padding: space.lg, borderRadius: radius.md, backgroundColor: c.sunken }}>
                <View style={{ width: 96, height: 96, overflow: 'hidden', padding: badPadding ? 0 : Number(v.padding), backgroundColor: badColour ? undefined : v.background, borderRadius: v.shape === 'circle' ? 48 : v.shape === 'rounded' ? 16 : 0 }}>
                  <Image source={picture(logo)} accessibilityLabel="Your logo in this style" contentFit={FIT[v.fit as keyof typeof FIT] ?? 'contain'} style={{ flex: 1 }} />
                </View>
              </View>
            ) : <Txt color="muted">There is no logo yet. Add one under Name, logo and contact.</Txt>}
            <Pick label="How the logo fills its place" value={v.fit} options={choices.logoFit} onChange={(fit) => set({ fit })} />
            <Pick label="Shape" value={v.shape} options={choices.logoShape} onChange={(shape) => set({ shape })} />
            <Field label="Space round the logo (0 to 24)" value={v.padding} keyboardType="number-pad" maxLength={2} error={badPadding} onChangeText={(t) => set({ padding: typedWhole(t) })} />
            <Field label="Colour behind the logo" hint="A colour code that starts with #, for example #ffffff for white." value={v.background} maxLength={7} autoCapitalize="none" autoCorrect={false} error={badColour} onChangeText={(background) => set({ background })} />
          </Card>
        </>
      )}
    </Screen>
  );
}
