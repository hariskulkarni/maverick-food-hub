/** Pausing a rider, with the choice to block sign-in too. Same words and same rules as the website. */
import { useState } from 'react';
import { Button, Field, Sheet, Toggle, Txt } from '@/components/ui';
import { saidBy } from './parts';

export function PauseSheet({ name, onClose, pause }: { name: string; onClose: () => void; /** Closes the sheet itself when it worked. */ pause: (reason: string, block: boolean) => Promise<void> }) {
  const [reason, setReason] = useState('');
  const [block, setBlock] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { await pause(reason.trim(), block); } catch (e) { setError(saidBy(e)); setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} busy={busy} title={block ? 'Block this rider?' : 'Pause this rider?'}>
      <Txt v="strong" translate="no">{name}</Txt>
      <Txt color="muted" accessibilityLiveRegion="polite">{block
        ? 'The rider is signed out of every device at once and cannot sign in. You can undo this.'
        : 'The rider goes offline and gets no orders. They can still sign in, see pay, ask for a withdrawal and write to support. They get a message with your reason.'}</Txt>
      <Field label="Reason (the rider reads it)" value={reason} onChangeText={(v) => { setReason(v); setError(''); }} maxLength={300} multiline error={error} />
      <Toggle title="Block sign-in too" sub="Only for a security problem." value={block} onChange={setBlock} disabled={busy} />
      <Button kind="danger" icon={block ? 'lock-closed' : 'pause'} title={block ? 'Block rider' : 'Pause rider'} busy={busy} disabled={!reason.trim()} onPress={() => void go()} />
    </Sheet>
  );
}
