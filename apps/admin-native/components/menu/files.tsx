/** An Excel file from the server: shared with another app, or saved in a folder of the phone. */
import { useState } from 'react';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Button, Sheet, Txt, useFeedback } from '@/components/ui';
import { bytesOf, saidBy } from '@/lib/menu';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function useFiles() {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [ready, setReady] = useState<{ name: string; bytes: Uint8Array } | null>(null);

  async function get(path: string, name: string, json?: unknown) {
    setBusy(name);
    setFailed(null);
    try { setReady({ name, bytes: await bytesOf(path, json) }); } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(null); }
  }
  async function share() {
    if (!ready) return;
    const file = new File(Paths.cache, ready.name);
    try {
      await file.write(ready.bytes);
      await Sharing.shareAsync(file.uri, { mimeType: XLSX, dialogTitle: ready.name });
      setReady(null);
    } catch { setFailed('The file could not be opened.'); }
  }
  async function save() {
    if (!ready) return;
    let folder: Directory;
    try { folder = await Directory.pickDirectoryAsync(); } catch { return; /* closed without a folder */ }
    try {
      await folder.createFile(ready.name, XLSX).write(ready.bytes);
      toast('Saved on this phone');
      setReady(null);
    } catch { setFailed('The file could not be saved there. Choose another folder.'); }
  }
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
