/** Fields and rows for keys that a person brings from Razorpay. Nothing here is stored on the phone. */
import { useState } from 'react';
import { View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { Button, Field, Txt, useFeedback } from '@/components/ui';
import { guard } from '@/lib/app-guard';
import { space, useTheme } from '@/lib/theme';

/** Letters and digits of 32 random bytes of Android. Null in a build without the module: then the person types one. */
export const newSecret = () => guard?.random(32).replace(/[^A-Za-z0-9]/g, '') ?? null;
export const openPage = (url: string) => void WebBrowser.openBrowserAsync(url);

export function SecretField({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  const [show, setShow] = useState(false);
  return (
    <View style={{ gap: space.xs }}>
      <Field label={label} value={value} onChangeText={onChange} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false} autoComplete="off" importantForAutofill="no" hint={hint} />
      {value ? <Button small kind="plain" icon={show ? 'eye-off' : 'eye'} title={show ? `Hide: ${label}` : `Show: ${label}`} onPress={() => setShow(!show)} style={{ alignSelf: 'flex-start' }} /> : null}
    </View>
  );
}
export function CopyRow({ label, value }: { label: string; value: string }) {
  const { toast } = useFeedback();
  return (
    <View style={{ gap: space.xs }}>
      <Txt v="small" color="muted">{label}</Txt>
      <Txt selectable translate="no">{value}</Txt>
      <Button small kind="soft" icon="copy" title={`Copy: ${label}`} onPress={() => void Clipboard.setStringAsync(value).then(() => toast('Copied'))} style={{ alignSelf: 'flex-start' }} />
    </View>
  );
}
export function Check({ ok, text }: { ok: boolean; text: string }) {
  const { c } = useTheme();
  return (
    <View accessible accessibilityLabel={text} accessibilityState={{ checked: ok }} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
      <Ionicons name={ok ? 'checkmark-circle' : 'ellipse-outline'} size={21} color={ok ? c.success : c.muted} />
      <Txt style={{ flex: 1 }}>{text}</Txt>
    </View>
  );
}
export function Events({ events }: { events: string[] }) {
  return <View style={{ gap: 2 }}><Txt v="strong">{`Active events: tick these ${events.length}`}</Txt>{events.map((e) => <Txt key={e} v="small" translate="no">{e}</Txt>)}</View>;
}
