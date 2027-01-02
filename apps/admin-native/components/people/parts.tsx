/** What the screens for people, access and the system share: the guarded step, a secret shown once, a CSV file. */
import { useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { saidBy } from '@/components/riders/parts';
import { Badge, Button, Card, Field, Txt, useFeedback, type IconName } from '@/components/ui';
import { confirmOwner, useSecret } from '@/lib/app-lock';
import { ApiError } from '@/lib/api';
import { space } from '@/lib/theme';
import { csvLine, MIN_PASSWORD, roleLabel, roleTone } from './rules';

export const big = { minHeight: 48 } as const;
export const RoleBadge = ({ role }: { role: string }) => <Badge text={roleLabel(role)} tone={roleTone(role)} />;
export const Head = ({ children }: { children: string }) => <Txt v="heading" accessibilityRole="header">{children}</Txt>;
export const Wrap = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{children}</View>;

type Question = Parameters<ReturnType<typeof useFeedback>['ask']>[0];
/**
 * Steps on the server, one at a time; `after` loads what the server then says, also when the answer was lost.
 * `guard` is for access, passwords, suspensions and money: a fresh unlock, then the question, then the call.
 */
export function useSteps(after?: () => unknown) {
  const { ask, toast } = useFeedback();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, call: () => Promise<unknown>) => {
    setBusy(key);
    try { await call(); return true; } catch (e) {
      toast(e instanceof ApiError && e.status > 0 && e.status < 500 ? saidBy(e) : 'We could not confirm this. It may have worked. Look at what is shown now before you try again.', 'danger');
      return false;
    } finally { await after?.(); setBusy(null); }
  };
  const guarding = useRef(false); // two quick taps come before the next render
  const guard = async (key: string, q: Question, call: (reason: string) => Promise<unknown>) => {
    if (guarding.current) return false;
    guarding.current = true;
    try {
      const no = await confirmOwner(q.title);
      if (no !== null) { if (no) toast(no, 'danger'); return false; }
      const reason = await ask(q);
      return reason === null ? false : await run(key, () => call(reason));
    } finally { guarding.current = false; }
  };
  return { busy, run, guard, ask, toast };
}

/** A password or key that is shown once. It lives in the state of the screen only, and is copied only by a tap. */
export function ShownOnce({ title, body, value, onDone }: { title: string; body: string; value: string; onDone?: () => void }) {
  useSecret('shown-once');
  const { toast } = useFeedback();
  return (
    <Card tone="warning">
      <Txt v="strong">{title}</Txt>
      <Txt v="small">{body}</Txt>
      <Txt v="heading" translate="no" style={{ letterSpacing: 1 }}>{value}</Txt>
      <Wrap>
        <Button small style={big} kind="outline" icon="copy" title="Copy" onPress={() => void Clipboard.setStringAsync(value).then(() => toast('Copied'))} />
        {onDone && <Button small style={big} kind="plain" title="Done, hide it" onPress={onDone} />}
      </Wrap>
    </Card>
  );
}

export function PasswordField({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  useSecret('password');
  const [seen, setSeen] = useState(false);
  return (
    <>
      <Field label={label} value={value} onChangeText={onChange} secureTextEntry={!seen} autoCapitalize="none" autoCorrect={false} autoComplete="new-password" importantForAutofill="no" maxLength={200}
        hint={hint ?? `At least ${MIN_PASSWORD} characters`} error={value && value.length < MIN_PASSWORD ? `${MIN_PASSWORD - value.length} more characters` : null} />
      <Button small style={big} kind="plain" icon={(seen ? 'eye-off' : 'eye') as IconName} title={seen ? 'Hide the password' : 'Show the password'} onPress={() => setSeen(!seen)} />
    </>
  );
}

/** The rows on the screen as a CSV file, handed to another app. The copy in the app's cache is deleted afterwards. */
export function useCsv() {
  const { toast } = useFeedback();
  return async (name: string, rows: (string | number | null | undefined)[][]) => {
    const file = new File(Paths.cache, `flavrly-${name}-${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}.csv`);
    try {
      await file.write(`\ufeff${rows.map(csvLine).join('\r\n')}`);
      await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: file.name });
    } catch { toast('The file could not be opened.', 'danger'); } finally {
      // The other app may still be reading it.
      setTimeout(() => { try { if (file.exists) file.delete(); } catch { /* the system clears its cache */ } }, 60_000);
    }
  };
}
