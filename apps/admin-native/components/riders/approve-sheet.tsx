/** Approving a rider needs the date of birth, read from the ID document. The server checks the age. */
import { useState } from 'react';
import { Button, Field, Sheet, Txt } from '@/components/ui';
import { dateFromTyped, dateToTyped } from '@/lib/map-core';
import { saidBy } from './parts';

export function ApproveSheet({ name, known, onClose, approve }: { name: string; known?: string | null; onClose: () => void; /** Closes the sheet itself when it worked. */ approve: (dateOfBirth: string) => Promise<void> }) {
  const [typed, setTyped] = useState(dateToTyped(known));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const date = dateFromTyped(typed);
  const go = async () => {
    if (!date) return setError('Enter the date as day, month, year. Example: 02/04/1999');
    setBusy(true);
    try { await approve(date); } catch (e) { setError(saidBy(e)); setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} busy={busy} title="Approve this rider?">
      <Txt v="strong" translate="no">{name}</Txt>
      <Txt color="muted">The rider can then go on duty and take orders. Check the date of birth on the ID document.</Txt>
      <Field label="Date of birth (day/month/year)" value={typed} onChangeText={(t) => { setTyped(t); setError(''); }} error={error} keyboardType="numbers-and-punctuation" maxLength={10} autoComplete="off" />
      <Button title="Approve" icon="checkmark" busy={busy} onPress={() => void go()} />
    </Sheet>
  );
}
