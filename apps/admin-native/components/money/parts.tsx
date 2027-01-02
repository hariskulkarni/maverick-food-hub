/** Small parts of the payment screens: a value to copy, a secret to type, and the care around a decision about money. */
import { useState, type ReactNode } from 'react';
import { View, type TextInputProps } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import { saidBy } from '@/components/riders/parts';
import { Button, Field, IconButton, Txt, useFeedback } from '@/components/ui';
import { api, ApiError, type ApiOptions } from '@/lib/api';
import { guard } from '@/lib/app-guard';
import { confirmOwner } from '@/lib/app-lock';
import { radius, space, useTheme } from '@/lib/theme';

/** Razorpay's own pages. They open in a browser tab over the app, so what was typed here stays. */
export const openPage = (url: string) => void WebBrowser.openBrowserAsync(url).catch(() => {});

/** A build without the module cannot make a strong secret: then the person types one. */
export const canMakeSecret = !!guard;
/** 48 random characters from Android's own generator. */
export const newSecret = (): string | null => (guard ? Array.from(atob(guard.random(24)), (ch) => ch.charCodeAt(0).toString(16).padStart(2, '0')).join('') : null);

export function CopyRow({ label, value }: { label: string; value: string }) {
  const { c } = useTheme();
  const [copied, setCopied] = useState(false);
  const copy = () => void Clipboard.setStringAsync(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => {});
  return (
    <View style={{ gap: 2 }}>
      <Txt v="small" color="muted">{label}</Txt>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, borderRadius: radius.md, backgroundColor: c.sunken, paddingLeft: space.md }}>
        <Txt v="small" selectable translate="no" style={{ flex: 1, paddingVertical: space.sm }}>{value}</Txt>
        <IconButton icon={copied ? 'checkmark' : 'copy-outline'} label={copied ? 'Copied' : `Copy ${label}`} onPress={copy} />
      </View>
    </View>
  );
}

export function SecretField({ label, ...p }: TextInputProps & { label: string }) {
  const [show, setShow] = useState(false);
  return (
    <View>
      <Field label={label} {...p} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false} autoComplete="off" importantForAutofill="no" style={{ paddingRight: 56 }} />
      <View style={{ position: 'absolute', right: 2, bottom: 2 }}><IconButton icon={show ? 'eye-off-outline' : 'eye-outline'} label={show ? `Hide ${label}` : `Show ${label}`} onPress={() => setShow(!show)} /></View>
    </View>
  );
}

export const Steps = ({ items }: { items: ReactNode[] }) => (
  <View style={{ gap: space.sm }}>
    {items.map((x, i) => <View key={i} style={{ flexDirection: 'row', gap: space.sm }}><Txt v="strong" num>{`${i + 1}.`}</Txt><Txt style={{ flex: 1 }}>{x}</Txt></View>)}
  </View>
);

/** Who is holding the phone, then the question that names the amount. Null: no. */
export function useSure() {
  const { ask, toast } = useFeedback();
  return async (title: string, question: Parameters<typeof ask>[0]) => {
    const refused = await confirmOwner(title);
    if (refused !== null) { if (refused) toast(refused, 'danger'); return null; }
    return ask(question);
  };
}

/** Sends one decision, then loads again what the server says, whatever the answer was. Never sends twice by itself. */
export function useSend(reload: () => Promise<void>) {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState<string | null>(null);
  const send = async (key: string, path: string, options: ApiOptions, ok: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(key);
    let error: string | null = null;
    try { await api(path, { timeoutMs: 60_000, ...options }); } catch (e) {
      error = e instanceof ApiError && e.status > 0 && e.status < 500 ? saidBy(e) : 'We could not confirm this. Look at the list before you try again.';
    }
    await reload();
    setBusy(null);
    toast(error ?? ok, error ? 'danger' : 'success');
    return !error;
  };
  return { busy, send };
}

export const Retry = ({ text, onPress, busy }: { text: string; onPress: () => void; busy?: boolean }) => (
  <View style={{ gap: space.sm }}><Txt color="danger" accessibilityLiveRegion="polite">{text}</Txt><Button kind="outline" icon="refresh" title="Try again" busy={busy} onPress={onPress} /></View>
);
