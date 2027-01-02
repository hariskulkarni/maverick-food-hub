/** Small parts shared by the rider pages. */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { TimeField } from '@/components/menu/parts';
import { saidBy } from '@/components/riders/parts';
import { Button, Field, Sheet, Txt, useFeedback } from '@/components/ui';
import { whenIso, type When } from '@/lib/fleet';
import { bytesOf } from '@/lib/menu';
import { space } from '@/lib/theme';

export const NUMBERS = { keyboardType: 'decimal-pad', autoComplete: 'off' } as const;
export const Tiles = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>{children}</View>;
export const Badges = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{children}</View>;

/** Runs one change at a time. The job returns what to say when it worked; a refusal shows the server's words. */
export function useRun() {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, job: () => Promise<string>): Promise<boolean> => {
    setBusy(key);
    try { toast(await job()); return true; } catch (e) { toast(saidBy(e), 'danger'); return false; } finally { setBusy(null); }
  };
  return { busy, run };
}

/** A day and a time, both India time. */
export function WhenField({ label, hint, value, onChange }: { label: string; hint: string; value: When; onChange: (w: When) => void }) {
  return (
    <View style={{ gap: space.sm }}>
      <Field label={label} hint={hint} value={value.d} onChangeText={(d) => onChange({ ...value, d })} error={whenIso(value) === undefined ? 'Enter the date as day, month, year. Example: 31/01/2027' : null}
        keyboardType="numbers-and-punctuation" maxLength={10} autoComplete="off" placeholder="dd/mm/yyyy" />
      {value.d.trim() ? <TimeField label="Time" value={value.m} onChange={(m) => onChange({ ...value, m })} /> : null}
    </View>
  );
}

const MIME: Record<string, string> = { csv: 'text/csv', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
/** A table from the server as a file: shared with another app, or saved in a folder of the phone. */
export function useTableFile() {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [ready, setReady] = useState<{ name: string; type: string; bytes: Uint8Array } | null>(null);
  const get = async (path: string, name: string) => {
    setBusy(name);
    setFailed(null);
    try { setReady({ name, type: MIME[name.split('.').pop() ?? ''] ?? 'application/octet-stream', bytes: await bytesOf(path) }); } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(null); }
  };
  const share = async () => {
    if (!ready) return;
    const file = new File(Paths.cache, ready.name);
    try {
      await file.write(ready.bytes);
      await Sharing.shareAsync(file.uri, { mimeType: ready.type, dialogTitle: ready.name });
      setReady(null);
    } catch { setFailed('The file could not be opened.'); }
  };
  const save = async () => {
    if (!ready) return;
    let folder: Directory;
    try { folder = await Directory.pickDirectoryAsync(); } catch { return; /* closed without a folder */ }
    try {
      await folder.createFile(ready.name, ready.type).write(ready.bytes);
      toast('Saved on this phone');
      setReady(null);
    } catch { setFailed('The file could not be saved there. Choose another folder.'); }
  };
  const sheet = (
    <Sheet open={!!ready} onClose={() => setReady(null)} title="Your file is ready">
      <Txt color="muted" translate="no">{ready?.name}</Txt>
      <Button icon="share-outline" title="Open or share" onPress={() => void share()} />
      <Button kind="outline" icon="download-outline" title="Save on this phone" onPress={() => void save()} />
      {failed ? <Txt v="small" color="danger" accessibilityLiveRegion="polite">{failed}</Txt> : null}
    </Sheet>
  );
  return { get, busy, sheet };
}
