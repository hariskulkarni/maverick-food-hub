/** The FSSAI number of a branch with its end date, or "no end date" with the day it was seen as active. */
import { Field, Toggle } from '@/components/ui';
import type { Licence } from '@/lib/setup-rules';

export function LicenceFields({ value: l, onChange }: { value: Licence; onChange: (l: Licence) => void }) {
  return (
    <>
      <Field label="FSSAI number" hint="14 digits, printed on the licence." value={l.number} onChangeText={(v) => onChange({ ...l, number: v.replace(/[^\d ]/g, '') })} keyboardType="number-pad" maxLength={20} />
      {!l.noEnd && <Field label="Valid until" placeholder="31/12/2027" value={l.until} onChangeText={(until) => onChange({ ...l, until })} keyboardType="numbers-and-punctuation" maxLength={10} />}
      <Toggle title="No end date" sub="For licences without a date on them." value={l.noEnd} onChange={(noEnd) => onChange({ ...l, noEnd, until: '', checked: '' })} />
      {l.noEnd && <Field label="Checked on FoSCoS as active" hint="Search the number on foscos.fssai.gov.in and type the day you saw it as active." placeholder="31/12/2026" value={l.checked} onChangeText={(checked) => onChange({ ...l, checked })} keyboardType="numbers-and-punctuation" maxLength={10} />}
    </>
  );
}
