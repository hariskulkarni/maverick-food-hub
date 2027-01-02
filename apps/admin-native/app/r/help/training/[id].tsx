import { useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Blocks, LangChips, Picture, useContentLang } from '@/components/help/blocks';
import { Note, Tick } from '@/components/menu/parts';
import { useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Row, Screen, Txt, useFeedback, type IconName } from '@/components/ui';
import { api } from '@/lib/api';
import { clock, day } from '@/lib/format';
import { firstStep, lessonBlocks, type Lesson, type Module, type QuizResult } from '@/lib/help';
import { videoSource } from '@/lib/help-training-video';
import { saidBy } from '@/lib/menu';
import { radius, space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

export default function TrainingModule() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const { toast } = useFeedback();
  const lang = useContentLang();
  const path = `/api/staff/training/${id}`;
  const load = useLoad<Module>(`${path}?lang=${lang}`);
  const m = load.data;
  const [chosen, setChosen] = useState<number | null>(null);
  const [contents, setContents] = useState(false);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<QuizResult | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  useQuickActions(null);

  const step = chosen ?? (m ? firstStep(m) : 0);
  const lesson = m?.lessons[step];
  const quiz = m?.quiz && step >= m.lessons.length ? m.quiz : null;
  const certified = m?.status.state === 'CERTIFIED';
  const done = !!lesson && !!m?.completedLessonIds.includes(lesson.id);
  const last = !!m && step + 1 >= m.lessons.length;
  const go = (n: number) => { setChosen(n); setResult(null); setContents(false); };

  async function run(work: () => Promise<void>) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try { await work(); } catch (e) { toast(saidBy(e), 'danger'); await load.reload(); } finally { sending.current = false; setBusy(false); }
  }
  const finish = () => run(async () => {
    if (!m || !lesson) return;
    const r = await api<{ module: Module }>(`${path}/lessons/${lesson.id}?lang=${lang}`, { method: 'POST' });
    load.mutate(() => r.module);
    if (!last || r.module.quiz) go(step + 1);
    else { setChosen(step); if (r.module.status.state === 'CERTIFIED') toast('Module complete. Your certificate is ready.'); }
  });
  const finishEmpty = () => run(async () => { await api(path, { method: 'POST' }); await load.reload(); });
  const submit = () => run(async () => {
    const r = await api<{ result: QuizResult; module: Module }>(`${path}/quiz?lang=${lang}`, { json: { answers } });
    setChosen(step);
    setResult(r.result);
    load.mutate(() => r.module);
    if (r.result.passed) toast(`Passed with ${r.result.scorePct}%. Your certificate is ready.`);
  });

  const rule = quiz?.eligibility;
  const passed = certified || rule?.reason === 'already_passed';
  const asking = !!quiz && !result && !passed && !!rule?.allowed;
  const footer = !m ? undefined
    : m.lessons.length === 0 && !m.quiz ? (certified ? undefined : <Button title="Mark as complete" busy={busy} onPress={() => void finishEmpty()} />)
    : lesson ? (done ? (!last || m.quiz ? <Button title={last ? 'Go to the quiz' : 'Next lesson'} icon="arrow-forward" onPress={() => go(step + 1)} /> : undefined)
      : <Button title={!last ? 'Done, next lesson' : m.quiz ? 'Done, go to the quiz' : 'Finish the module'} icon="checkmark" busy={busy} onPress={() => void finish()} />)
    : asking ? <Button title="Send my answers" busy={busy} disabled={!quiz.questions.every((q) => answers[q.id] !== undefined)} onPress={() => void submit()} />
    : result && !result.passed ? <Button title="Take the quiz again" icon="refresh" onPress={() => { setResult(null); setAnswers({}); void load.reload(); }} />
    : undefined;

  return (
    <Screen title="Training" back load={load} footer={footer} top={m ? <LangChips available={m.languages} /> : undefined}>
      {m && (
        <>
          <Txt v="title" translate="no" accessibilityRole="header">{m.title}</Txt>
          {m.summary ? <Txt color="muted" translate="no">{m.summary}</Txt> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {m.isRequired && <Badge text="Required" tone="warning" />}
            {m.status.needsRecert && <Badge text="Certify again" tone="danger" />}
            {m.status.overdue && <Badge text="Overdue" tone="danger" />}
            {certified && <Badge text="Certified" tone="success" icon="ribbon" />}
            <Badge text={`${m.durationMin} min`} icon="time-outline" />
          </View>
          <View style={{ height: 8, borderRadius: radius.pill, backgroundColor: c.sunken, overflow: 'hidden' }}><View style={{ height: 8, width: `${m.status.progressPct}%`, backgroundColor: certified ? c.success : c.primary }} /></View>
          <Txt v="small" color="muted">{`${m.status.lessonsDone} of ${m.status.lessonsTotal} lessons done`}</Txt>
          {m.status.dueAt && !certified ? <Txt v="small" color="muted">{`Finish it by ${day(m.status.dueAt)}`}</Txt> : null}
          {certified && m.status.certificateCode && (
            <Card tone="success">
              <Txt v="heading">Your Flavrly certificate</Txt>
              <Txt v="strong" translate="no" selectable>{m.status.certificateCode}</Txt>
              {m.completedAt && <Txt v="small">{`Issued ${day(m.completedAt)}, version ${m.version}`}</Txt>}
            </Card>
          )}
          {m.lessons.length === 0 && !m.quiz && <Txt color="muted">This module has no lessons yet.</Txt>}

          {(m.lessons.length > 1 || m.quiz) && (
            <Card>
              <Button kind="plain" icon={contents ? 'chevron-up' : 'list'} title={contents ? 'Hide the contents' : 'Show the contents'} onPress={() => setContents(!contents)} />
              {contents && m.lessons.map((l, i) => <Row key={l.id} raw icon={m.completedLessonIds.includes(l.id) ? 'checkmark-circle' : 'ellipse-outline'} tone={i === step ? 'primary' : m.completedLessonIds.includes(l.id) ? 'success' : 'neutral'} title={`${i + 1}. ${l.title}`} onPress={() => go(i)} />)}
              {contents && m.quiz && <Row icon={certified ? 'checkmark-circle' : 'help-circle-outline'} tone={quiz ? 'primary' : 'neutral'} title={`Quiz with ${m.quiz.questions.length} questions`} onPress={() => go(m.lessons.length)} />}
            </Card>
          )}

          {lesson && (
            <>
              <Txt v="small" color="muted">{`Lesson ${step + 1} of ${m.lessons.length}`}</Txt>
              <Txt v="title" translate="no" accessibilityRole="header">{lesson.title}</Txt>
              <LessonBody key={lesson.id} lesson={lesson} />
              {done && <Badge text="Done" tone="success" icon="checkmark" />}
            </>
          )}

          {quiz && (
            <>
              <Txt v="title" accessibilityRole="header">Quiz</Txt>
              <Txt color="muted">{`You pass with ${quiz.passMarkPct}%`}</Txt>
              {quiz.maxAttempts ? <Txt v="small" color="muted">{`${rule?.attemptsLeft ?? 0} of ${quiz.maxAttempts} attempts left`}</Txt> : null}
              {result ? <Results quiz={quiz} result={result} answers={answers} />
                : passed ? <Note tone="info">{quiz.lastAttempt ? `You passed this quiz with ${quiz.lastAttempt.scorePct}%.` : 'You passed this quiz.'}</Note>
                : !rule?.allowed ? (
                  <Note>{rule?.reason === 'lessons_incomplete' ? 'Finish every lesson to unlock the quiz.'
                    : rule?.reason === 'cooldown' ? (rule.retryAt ? `You can try again at ${clock(rule.retryAt)}. Read the lessons once more until then.` : 'You can try again a little later. Read the lessons once more until then.')
                    : 'You have used all your attempts for this version. Ask Flavrly support to reset them.'}</Note>
                ) : quiz.questions.map((q, n) => (
                  <Card key={q.id}>
                    <Txt v="heading" translate="no">{`${n + 1}. ${q.prompt}`}</Txt>
                    <View accessibilityRole="radiogroup">{q.options.map((o, i) => <Tick key={i} raw title={o} on={answers[q.id] === i} onPress={() => setAnswers({ ...answers, [q.id]: i })} />)}</View>
                  </Card>
                ))}
            </>
          )}
        </>
      )}
    </Screen>
  );
}

function LessonBody({ lesson }: { lesson: Lesson }) {
  const { toast } = useFeedback();
  const [ticked, setTicked] = useState<number[]>([]);
  const video = lesson.kind === 'VIDEO' ? videoSource(lesson.mediaUrl) : null;
  const play = () => void Linking.openURL(lesson.mediaUrl!.trim()).catch(() => toast('No app on this phone can play this video.', 'danger'));
  return (
    <>
      {lesson.kind === 'IMAGE' && lesson.mediaUrl && <Picture src={lesson.mediaUrl} alt={lesson.title} />}
      {video && (video.kind === 'invalid' ? <Note>This video link is not valid.</Note> : <Button icon="play-circle" title="Play the video" onPress={play} />)}
      <Blocks blocks={lessonBlocks(lesson.body)} />
      {lesson.kind === 'CHECKLIST' && lesson.checklistItems.length > 0 && (
        <Card>{lesson.checklistItems.map((x, i) => <Tick key={i} raw title={x} on={ticked.includes(i)} onPress={() => setTicked(ticked.includes(i) ? ticked.filter((t) => t !== i) : [...ticked, i])} />)}</Card>
      )}
    </>
  );
}

function Results({ quiz, result, answers }: { quiz: NonNullable<Module['quiz']>; result: QuizResult; answers: Record<string, number> }) {
  return (
    <>
      <Card tone={result.passed ? 'success' : 'danger'}>
        <Txt v="heading">{result.passed ? 'You passed!' : 'Not passed this time'}</Txt>
        <Txt>{`${result.correctCount} of ${result.totalCount} right, ${result.scorePct}%`}</Txt>
        {!result.passed && <Txt>Read the lessons again, then take the quiz once more.</Txt>}
      </Card>
      {quiz.questions.map((q, n) => {
        const r = result.questions.find((x) => x.questionId === q.id);
        const mine = answers[q.id];
        const icon: IconName = r?.correct ? 'checkmark-circle' : 'close-circle';
        return (
          <Card key={q.id}>
            <Txt v="strong" translate="no">{`${n + 1}. ${q.prompt}`}</Txt>
            <Badge text={r?.correct ? 'Right' : 'Wrong'} tone={r?.correct ? 'success' : 'danger'} icon={icon} />
            <Txt v="small" color="muted">Your answer</Txt>
            <Txt translate="no">{mine === undefined ? '—' : q.options[mine]}</Txt>
            {r && !r.correct && r.correctIndex !== null && <><Txt v="small" color="muted">Right answer</Txt><Txt translate="no" color="success">{q.options[r.correctIndex]}</Txt></>}
            {r?.explanation ? <Txt translate="no">{r.explanation}</Txt> : null}
          </Card>
        );
      })}
    </>
  );
}
