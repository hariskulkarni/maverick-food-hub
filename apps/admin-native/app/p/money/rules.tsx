import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Fold, Heading, Line, useAct, useSuperAdmin } from '@/components/platform-money';
import { useDebounced } from '@/components/platform/hooks';
import { readDay } from '@/components/platform/rules';
import { Badge, Button, Card, Chips, Empty, Field, Screen, Txt, useFeedback } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { dayClock } from '@/lib/format';
import { breakdownParts, minutesToTime, nextVersionName, RULE_DEFAULTS, RULE_SECTIONS, ruleLook, rupees, SCENARIOS, timeToMinutes, type Breakdown, type Rule, type RuleKey } from '@/lib/money-rules';
import { space } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Rules { rule: Rule | null; history: Rule[]; stats: { deliveries: number; avg: number; sum: number } }
const KEYS = Object.keys(RULE_DEFAULTS) as RuleKey[];
const CLOCKS = new Set(RULE_SECTIONS.flatMap((s) => s.fields).filter((f) => f.clock).map((f) => f.key));
const shown = (k: RuleKey, v: number) => (CLOCKS.has(k) ? minutesToTime(v) : String(v));
const read = (k: RuleKey, v: string) => (CLOCKS.has(k) ? timeToMinutes(v) : /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : null);

/** '' when empty, null when it cannot be read, else the moment in India as ISO. */
function moment(day: string, time: string): string | null {
  if (!day.trim() && !time.trim()) return '';
  const d = readDay(day), m = timeToMinutes(time || '00:00');
  return d && m !== null ? new Date(Date.parse(`${d}T00:00:00+05:30`) + m * 60_000).toISOString() : null;
}

export default function PayRules() {
  const load = useLoad<Rules>('/api/app/admin/money/rules');
  const [tab, setTab] = useState<'now' | 'edit'>('now');
  const mayAct = useSuperAdmin();
  const d = load.data;
  return (
    <Screen title="Rider pay rules" back load={load} top={mayAct ? <Chips value={tab} onChange={setTab} items={[{ id: 'now', label: 'Rules' }, { id: 'edit', label: 'New rule' }]} /> : null}>
      {d && tab === 'now' && (
        <>
          <Card>
            <Heading>Last 30 days</Heading>
            <Line label="Deliveries" value={d.stats.deliveries.toLocaleString('en-IN')} />
            <Line label="Average pay for a trip" value={rupees(d.stats.avg)} />
            <Line label="Paid to riders" value={rupees(d.stats.sum)} />
          </Card>
          {d.rule ? (
            <Card>
              <Heading>Current rule</Heading>
              <Txt v="strong" translate="no">{d.rule.name}</Txt>
              <Values rule={d.rule} />
            </Card>
          ) : <Empty title="No pay rule yet" />}
          {d.history.length > 0 && <Heading>History</Heading>}
          {d.history.map((r) => {
            const [label, tone] = ruleLook(r, d.rule?.id);
            return (
              <Fold key={r.id} title={r.name} sub={r.effectiveTo ? `${dayClock(r.effectiveFrom)} to ${dayClock(r.effectiveTo)}` : `From ${dayClock(r.effectiveFrom)}`}>
                <Badge text={label} tone={tone} />
                {r.notes ? <Txt translate="no">{r.notes}</Txt> : null}
                <Values rule={r} />
              </Fold>
            );
          })}
        </>
      )}
      {/* Stays in place while the rules tab is looked at, so nothing typed is lost. */}
      {d && mayAct && <View style={{ display: tab === 'edit' ? 'flex' : 'none', gap: space.md }}><Editor current={d.rule} names={d.history.map((r) => r.name)} reload={load.reload} done={() => setTab('now')} /></View>}
    </Screen>
  );
}

function Values({ rule }: { rule: Rule }) {
  return <>{RULE_SECTIONS.flatMap((s) => s.fields).filter((f) => Number(rule[f.key]) !== 0).map((f) => (
    <Line key={f.key} label={f.label} value={f.clock ? minutesToTime(Number(rule[f.key])) : f.unit === '₹' ? rupees(rule[f.key]) : `${Number(rule[f.key])}${f.unit ? ` ${f.unit}` : ''}`} />
  ))}</>;
}

function Editor({ current, names, reload, done }: { current: Rule | null; names: string[]; reload: () => Promise<void>; done: () => void }) {
  const { act, busy, notice } = useAct(reload);
  const { ask, toast } = useFeedback();
  const [f, setF] = useState(() => Object.fromEntries(KEYS.map((k) => [k, shown(k, Number(current?.[k] ?? RULE_DEFAULTS[k]))])) as Record<RuleKey, string>);
  const [name, setName] = useState(current?.name ?? 'Default v1');
  const [notes, setNotes] = useState(current?.notes ?? '');
  const [when, setWhen] = useState({ fromDay: '', fromTime: '', toDay: '', toTime: '' });

  const from = moment(when.fromDay, when.fromTime), to = moment(when.toDay, when.toTime);
  const numbers = Object.fromEntries(KEYS.map((k) => [k, read(k, f[k])])) as Record<RuleKey, number | null>;
  const wrong = KEYS.some((k) => numbers[k] === null) || from === null || to === null || name.trim().length < 2;
  const body = { ...numbers, name: name.trim(), notes: notes.trim(), effectiveFrom: from || undefined, effectiveTo: to || null };
  const payload = useDebounced(wrong ? null : JSON.stringify(numbers), 400);
  const [calc, setCalc] = useState<{ for: string; results?: { label: string; breakdown: Breakdown }[]; error?: string } | null>(null);
  useEffect(() => {
    if (!payload) return;
    let live = true;
    api<{ results: { label: string; breakdown: Breakdown }[] }>('/api/platform/payouts/preview', { json: { rule: JSON.parse(payload), scenarios: SCENARIOS } })
      .then((r) => { if (live) setCalc({ for: payload, results: r.results }); })
      .catch((e: ApiError) => { if (live) setCalc({ for: payload, error: e.message }); });
    return () => { live = false; };
  }, [payload]);

  const effect = to ? 'This rule runs until it ends. Then the rule before it applies again.' : from ? 'The current rule stays until this one starts.' : 'Saving replaces the current rule at once.';
  const also = 'Any rule already scheduled to start while this one runs is dropped. Orders already taken keep their rule.';
  const save = async () => {
    const r = await act({
      id: 'save', path: '/api/platform/payouts', json: body, done: 'Saved.',
      ask: { title: from ? `Schedule ${name.trim()}?` : `Use ${name.trim()} from now on?`, body: `It decides what every platform rider earns. Base pay ${rupees(numbers.baseAmount ?? 0)}, ${rupees(numbers.perKmAmount ?? 0)} per km.${from ? ` Starts ${dayClock(from)}.` : ''}${to ? ` Ends ${dayClock(to)}.` : ''} ${effect} ${also}`, yes: from ? 'Schedule this rule' : 'Save as the active rule' },
    });
    if (r) done();
  };
  const reset = async () => {
    if ((await ask({ title: 'Reset all fields to the defaults?', yes: 'Reset' })) === null) return;
    setF(Object.fromEntries(KEYS.map((k) => [k, shown(k, RULE_DEFAULTS[k])])) as Record<RuleKey, string>);
    setName(`${name} (reset)`);
    setWhen({ fromDay: '', fromTime: '', toDay: '', toTime: '' });
  };
  const clone = () => { setName(nextVersionName(name, names)); setWhen({ fromDay: '', fromTime: '', toDay: '', toTime: '' }); toast('Copied. Change what you need and save.', 'info'); };

  return (
    <>
      {notice}
      <Card>
        <Field label="Name of this rule" value={name} onChangeText={setName} error={name.trim().length < 2 ? 'Enter a name.' : null} />
        <Field label="Notes for your records" value={notes} onChangeText={setNotes} multiline />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button small kind="soft" icon="copy" title="Copy as new" onPress={clone} />
          <Button small kind="outline" icon="refresh" title="Reset" onPress={() => void reset()} />
        </View>
      </Card>
      <Fold title="When it applies" sub="Empty: from now on, without an end">
        <Field label="Starts on day" value={when.fromDay} onChangeText={(v) => setWhen({ ...when, fromDay: v })} placeholder="31/12/2026" keyboardType="numbers-and-punctuation" error={from === null ? 'Write the day like 31/12/2026 and the time like 18:30.' : null} />
        <Field label="Starts at time" value={when.fromTime} onChangeText={(v) => setWhen({ ...when, fromTime: v })} placeholder="18:30" keyboardType="numbers-and-punctuation" hint="India time" />
        <Field label="Ends on day" value={when.toDay} onChangeText={(v) => setWhen({ ...when, toDay: v })} placeholder="31/12/2026" keyboardType="numbers-and-punctuation" error={to === null ? 'Write the day like 31/12/2026 and the time like 18:30.' : null} />
        <Field label="Ends at time" value={when.toTime} onChangeText={(v) => setWhen({ ...when, toTime: v })} placeholder="23:00" keyboardType="numbers-and-punctuation" hint="India time" />
      </Fold>
      {RULE_SECTIONS.map((s) => (
        <Fold key={s.id} title={s.title} sub={s.sub} open={s.id === 'base'}>
          {s.fields.map((x) => (
            <Field key={x.key} label={x.unit ? `${x.label} (${x.unit})` : x.label} value={f[x.key]} onChangeText={(v) => setF({ ...f, [x.key]: v })} keyboardType={x.clock ? 'numbers-and-punctuation' : 'decimal-pad'} hint={x.hint}
              error={numbers[x.key] === null ? (x.clock ? 'Write the time like 18:30.' : 'Enter a number, 0 or more.') : null} />
          ))}
        </Fold>
      ))}
      <Heading>What riders would earn</Heading>
      {calc?.error ? <Card tone="danger"><Txt>{calc.error}</Txt></Card> : null}
      {!calc && <Txt color="muted">Calculating…</Txt>}
      {calc?.results && calc.for !== payload && <Txt color="muted">Fix the fields above to calculate again.</Txt>}
      {calc?.results?.map((r, i) => (
        <Card key={SCENARIOS[i]!.label}>
          <Line label={SCENARIOS[i]!.label} value={rupees(r.breakdown.payout)} strong />
          {r.breakdown.applied.ceiling > 0 && r.breakdown.subtotal > r.breakdown.applied.ceiling && <Badge text={`Limited, was ${rupees(r.breakdown.subtotal)}`} tone="warning" />}
          {r.breakdown.applied.floor > 0 && r.breakdown.subtotal < r.breakdown.applied.floor && <Badge text={`Raised to the minimum of ${rupees(r.breakdown.applied.floor)}`} tone="success" />}
          {breakdownParts(r.breakdown).map(([label, v]) => <Line key={label} label={label} value={rupees(v)} color={v < 0 ? 'danger' : undefined} />)}
        </Card>
      ))}
      <Card tone="warning"><Txt>{effect}</Txt><Txt>{also}</Txt></Card>
      <Button title={from ? 'Schedule this rule' : 'Save as the active rule'} busy={busy === 'save'} disabled={!!busy || wrong} onPress={() => void save()} />
    </>
  );
}
