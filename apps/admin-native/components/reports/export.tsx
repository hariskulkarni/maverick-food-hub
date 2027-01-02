/** A file of the server or a QR picture: opened or shared with another app, or saved in a folder of the phone. */
import { useEffect, useState } from 'react';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Button, Sheet, Txt, useFeedback } from '@/components/ui';
import { bytesOf, saidBy } from '@/lib/menu';

const TYPES: Record<string, string> = { csv: 'text/csv', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', png: 'image/png' };
const typeOf = (name: string) => TYPES[name.slice(name.lastIndexOf('.') + 1)] ?? 'application/octet-stream';
/** The other app reads the file after Android has closed the share panel, so the file stays this much longer. */
const KEEP_MS = 60_000;

const folder = () => new Directory(Paths.cache, 'exports');
/** Files with money and phone numbers do not stay on the phone, also when the app was closed in between. */
function clear() { try { if (folder().exists) folder().delete(); } catch { /* tried again when the next export screen opens */ } }

export function useExport() {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [ready, setReady] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  useEffect(clear, []);

  const close = () => { setReady(null); setFailed(null); };
  async function get(path: string, name: string) {
    setBusy(name);
    try { setReady({ name, bytes: await bytesOf(path) }); } catch (e) { toast(saidBy(e), 'danger'); } finally { setBusy(null); }
  }
  async function share() {
    if (!ready) return;
    try {
      folder().create({ idempotent: true, intermediates: true });
      const file = new File(folder(), ready.name);
      await file.write(ready.bytes);
      await Sharing.shareAsync(file.uri, { mimeType: typeOf(ready.name), dialogTitle: ready.name });
      close();
    } catch { setFailed('The file could not be opened.'); }
    setTimeout(clear, KEEP_MS);
  }
  async function save() {
    if (!ready) return;
    let to: Directory;
    try { to = await Directory.pickDirectoryAsync(); } catch { return; /* closed without a folder */ }
    try {
      await to.createFile(ready.name, typeOf(ready.name)).write(ready.bytes);
      close();
      toast('Saved on this phone');
    } catch { setFailed('The file could not be saved there. Choose another folder.'); }
  }
  const sheet = (
    <Sheet open={!!ready} onClose={close} title="Your file is ready">
      <Txt color="muted" translate="no">{ready?.name}</Txt>
      <Button icon="share-outline" title="Open or share" onPress={() => void share()} />
      <Button kind="outline" icon="download-outline" title="Save on this phone" onPress={() => void save()} />
      {failed ? <Txt v="small" color="danger" accessibilityLiveRegion="polite">{failed}</Txt> : null}
    </Sheet>
  );
  /** `give` is for bytes that are on the phone already. */
  return { get, give: setReady, busy, sheet };
}
