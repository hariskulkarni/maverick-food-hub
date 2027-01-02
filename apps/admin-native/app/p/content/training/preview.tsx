import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { LessonView } from '@/components/content/lesson-view';
import { Note, Segments, Tick } from '@/components/menu/parts';
import { Badge, Button, Card, Empty, Screen, Txt } from '@/components/ui';
import { asLearner, grade, languagesOf, LANG_NAME, type Module } from '@/lib/content-training';
import { useSession } from '@/lib/session';
import { radius, space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

/** The saved module as a learner sees it. Nothing is recorded, and the quiz is marked on this phone. */
export default function TrainingPreview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { c } = useTheme();
  const { me } = useSession();
  const read = !!me?.can.includes('cms:read');
  const load = useLoad<{ module: Module }>(read ? `/api/platform/training-modules/${id}` : null);
  const [lang, setLang] = useState('en');
  const [at, setAt] = useState(0);
  const [answers, setAnswers] = useState<(number | undefined)[]>([]);
  const [done, setDone] = useState(false);
  if (!read) return <Screen title="Preview" back><Note>You do not have access to this.</Note></Screen>;
  const m = load.data?.module;
  if (!m) return <Screen title="Preview" back load={load} />;
  const x = asLearner(m, lang);
  const lesson = x.lessons[at];
  const total = x.lessons.length + (x.questions.length ? 1 : 0);
  const result = done ? grade(x.questions.map((q) => q.correct), answers, m.passMarkPct) : null;
  const ready = x.questions.every((_, i) => answers[i] !== undefined);
  const again = () => { setAnswers([]); setDone(false); };
  const footer = lesson ? <Button icon="checkmark" title={at + 1 < total ? 'Done, next' : 'Finish'} onPress={() => (at + 1 < total ? setAt(at + 1) : router.back())} />
    : result ? <><Button title="Finish" onPress={() => router.back()} /><Button kind="outline" icon="refresh" title="Take the quiz again" onPress={again} /></>
      : x.questions.length ? <Button title="Check my answers" disabled={!ready} onPress={() => setDone(true)} /> : undefined;
  return (
    <Screen key={`${at}${done}`} title={x.title} sub="Preview. Nothing is recorded." back footer={footer}
      top={total > 1 ? <View accessible accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: total, now: at + 1 }} style={{ flexDirection: 'row', gap: space.xs, paddingHorizontal: space.lg }}>{Array.from({ length: total }, (_, i) => <View key={i} style={{ flex: 1, height: 5, borderRadius: radius.pill, backgroundColor: i <= at ? c.primary : c.border }} />)}</View> : undefined}>
      {!m.isActive && <Badge text="Draft" />}
      {languagesOf(m).length > 1 && <Segments label="Language" value={lang} options={languagesOf(m).map((l) => ({ id: l, label: LANG_NAME[l] ?? l }))} onChange={setLang} />}
      {at === 0 && x.summary ? <Txt color="muted" translate="no">{x.summary}</Txt> : null}
      {total === 0 && <Empty icon="school-outline" title="No lessons yet" />}
      {lesson && <LessonView lesson={lesson} />}
      {at > 0 && !done && <Button kind="plain" icon="arrow-back" title="The lesson before" onPress={() => setAt(at - 1)} />}
      {result && <Card tone={result.passed ? 'success' : 'danger'}><Txt v="title" num>{`${result.pct}%`}</Txt><Txt v="strong">{result.passed ? 'Passed' : 'Not passed yet'}</Txt><Txt>{`${result.right} of ${x.questions.length} answers are right. ${m.passMarkPct}% is needed.`}</Txt></Card>}
      {!lesson && x.questions.map((q, i) => (
        <Card key={i}>
          <Txt v="strong" translate="no">{`${i + 1}. ${q.prompt}`}</Txt>
          {q.options.map((o, n) => <Tick key={n} raw title={o} on={answers[i] === n} disabled={done} onPress={() => setAnswers((a) => { const b = [...a]; b[i] = n; return b; })} />)}
          {done && <Badge text={answers[i] === q.correct ? 'Right' : 'Wrong'} tone={answers[i] === q.correct ? 'success' : 'danger'} icon={answers[i] === q.correct ? 'checkmark-circle' : 'close-circle'} />}
          {done && answers[i] !== q.correct && <Txt translate="no">{q.options[q.correct]}</Txt>}
          {done && q.explanation ? <Txt v="small" color="muted" translate="no">{q.explanation}</Txt> : null}
        </Card>
      ))}
    </Screen>
  );
}
