import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { LangChips, useContentLang } from '@/components/help/blocks';
import { Badge, Button, Card, Chips, Empty, Note, Screen, Skeleton, Txt } from '@/components/ui';
import { day } from '@/lib/format';
import { radius, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Item { id: string; title: string; summary: string | null; durationMin: number; isRequired: boolean; languages: string[]; lessonsCount: number; questionCount: number; completed: boolean; status: { state: string; progressPct: number; needsRecert: boolean; overdue: boolean } }
interface Library { modules: Item[]; completedCount: number; totalCount: number; requiredRemaining: number; requiredOverdue: number; recertRequired: number }
interface Certificate { id: string; code: string; moduleTitle: string; moduleVersion: number; isCurrent: boolean; scorePct: number | null; issuedAt: string }
const STATE: Record<string, string> = { NOT_STARTED: 'Not started', IN_PROGRESS: 'In progress', QUIZ_READY: 'Quiz left to do', CERTIFIED: 'Certified', RECERT_REQUIRED: 'Certify again' };
type Tab = 'library' | 'certificates';

export default function Training() {
  const lang = useContentLang();
  const [tab, setTab] = useState<Tab>('library');
  const load = useLoad<Library>(`/api/staff/training?lang=${lang}`);
  const d = load.data;
  const languages = [...new Set((d?.modules ?? []).flatMap((m) => m.languages))];
  return (
    <Screen title="Training" back load={load}
      top={<>
        <Chips<Tab> value={tab} onChange={setTab} items={[{ id: 'library', label: d ? `Lessons ${d.completedCount}/${d.totalCount}` : 'Lessons' }, { id: 'certificates', label: 'Certificates' }]} />
        {tab === 'library' && <LangChips available={languages} />}
      </>}>
      {tab === 'certificates' ? <Certificates lang={lang} /> : d && (
        <>
          {d.requiredRemaining > 0 && <Note tone={d.requiredOverdue ? 'danger' : 'warning'}>{d.requiredOverdue ? `${d.requiredRemaining} required modules left, ${d.requiredOverdue} overdue` : `${d.requiredRemaining} required modules left`}</Note>}
          {d.recertRequired > 0 && <Note>{`${d.recertRequired} modules were updated. Please certify again.`}</Note>}
          {d.modules.length === 0 && <Empty icon="school-outline" title="No training yet" body="Flavrly publishes lessons for your role here." />}
          <Modules title="Required" items={d.modules.filter((m) => m.isRequired)} />
          <Modules title="Optional" items={d.modules.filter((m) => !m.isRequired)} />
        </>
      )}
    </Screen>
  );
}

function Modules({ title, items }: { title: string; items: Item[] }) {
  const { c } = useTheme();
  const router = useRouter();
  if (!items.length) return null;
  return (
    <>
      <Txt v="heading" accessibilityRole="header">{title}</Txt>
      {items.map((m) => (
        <Card key={m.id} onPress={() => router.push(`/help/training/${m.id}`)} label={m.title}>
          <Txt v="strong" translate="no">{m.title}</Txt>
          {m.summary ? <Txt v="small" color="muted" translate="no" numberOfLines={3}>{m.summary}</Txt> : null}
          <View style={{ height: 6, borderRadius: radius.pill, backgroundColor: c.sunken, overflow: 'hidden' }}><View style={{ height: 6, width: `${m.status.progressPct}%`, backgroundColor: m.completed ? c.success : c.primary }} /></View>
          <Txt v="small" color="muted">{m.questionCount ? `${m.durationMin} min, ${m.lessonsCount} lessons, quiz with ${m.questionCount} questions` : `${m.durationMin} min, ${m.lessonsCount} lessons`}</Txt>
          <Badge text={m.status.overdue && !m.completed ? 'Overdue' : STATE[m.status.state] ?? m.status.state} tone={m.completed ? 'success' : m.status.needsRecert || m.status.overdue ? 'danger' : 'neutral'} icon={m.completed ? 'checkmark' : undefined} />
        </Card>
      ))}
    </>
  );
}

function Certificates({ lang }: { lang: string }) {
  const load = useLoad<{ certificates: Certificate[] }>(`/api/staff/training/certificates?lang=${lang}`);
  if (load.loading) return <Skeleton />;
  if (!load.data) return <Failed text={load.error?.message} again={load.refresh} />;
  if (!load.data.certificates.length) return <Empty icon="ribbon-outline" title="No certificates yet" body="Finish a module and pass its quiz to earn one." />;
  return load.data.certificates.map((x) => (
    <Card key={x.id}>
      <Txt v="heading" translate="no">{x.moduleTitle}</Txt>
      <Txt color="muted">{x.scorePct === null ? `Issued ${day(x.issuedAt)}, version ${x.moduleVersion}` : `Issued ${day(x.issuedAt)}, version ${x.moduleVersion}, ${x.scorePct}%`}</Txt>
      <Txt v="strong" translate="no" selectable>{x.code}</Txt>
      {x.isCurrent ? <Badge text="Valid" tone="success" icon="ribbon" /> : <Txt v="small" color="danger">There is a newer version. Certify again.</Txt>}
    </Card>
  ));
}

const Failed = ({ text, again }: { text?: string; again: () => void }) => <Empty icon="alert-circle-outline" title="This did not load" body={text} action={<Button icon="refresh" title="Try again" onPress={again} />} />;
