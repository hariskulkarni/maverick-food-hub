import { useEffect, useState } from 'react';
import { View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useRun, useTableFile } from '@/components/fleet/parts';
import { Segments } from '@/components/menu/parts';
import { useQuickActions } from '@/components/shell';
import { Badge, Button, Card, Field, Screen, Skeleton, Txt, useFeedback } from '@/components/ui';
import { api } from '@/lib/api';
import { dayClock } from '@/lib/format';
import { bytesOf, saidBy } from '@/lib/menu';
import { useDraft } from '@/lib/support-drafts';
import { BUG_AREA_LABEL, BUG_STATUS_LABEL, BUG_TONE, roleName, type BugRow, type BugStatus } from '@/lib/support-tickets';
import { radius, space, useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

interface Detail extends Omit<BugRow, 'alike'> {
  contact: string | null; notes: string | null; userId: string | null; userName: string | null; restaurantName: string | null; markdown: string;
  context: {
    device?: string | null; screen?: string | null; online?: boolean | null; pictureNote?: string | null;
    errors: { at?: string | null; message: string; stack?: string | null }[];
    requests: { at?: string | null; method: string; path: string; status: number; requestId?: string | null }[];
    pages: { at?: string | null; path: string }[];
  };
  serverErrors: { matchedBy: string; lastSeenAt: string; method: string | null; route: string | null; statusCode: number | null; message: string; stack: string | null }[];
}
const time = (at?: string | null) => (at ? dayClock(at) : '');

export default function Bug() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { toast } = useFeedback();
  const path = `/api/platform/bugs/${id}`;
  const load = useLoad<Detail>(path, { everyMs: 30_000, on: 'support' });
  const d = load.data;
  const file = useTableFile();
  const { busy, run } = useRun();
  const [notes, setNotes, clear] = useDraft(`bug/${id}`, d?.notes ?? '');
  useQuickActions(null);

  const save = (key: string, json: { status: BugStatus; notes: string }) => run(key, async () => {
    await api(path, { method: 'PATCH', json });
    load.mutate((x) => ({ ...x, ...json }));
    return 'Saved';
  });
  const copy = async () => {
    try { await Clipboard.setStringAsync(d!.markdown); toast('Copied. Paste it into Claude, and add the picture if you need it.'); } catch { toast('Could not copy. Download the report instead.', 'danger'); }
  };
  return (
    <Screen title="Bug report" back load={load}>
      {d && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Badge text={BUG_STATUS_LABEL[d.status]} tone={BUG_TONE[d.status]} />
            <Badge text={BUG_AREA_LABEL[d.area] ?? d.area} />
            <Badge text={roleName(d.role)} icon="person-outline" />
          </View>
          <Txt v="heading" translate="no" selectable>{d.message}</Txt>
          <Txt v="small" color="muted">{dayClock(d.createdAt)}</Txt>
          <Button icon="copy-outline" title="Copy for Claude" onPress={() => void copy()} />
          <Button kind="outline" icon="download-outline" title="Download" busy={!!file.busy} onPress={() => void file.get(`/api/platform/bugs/export?id=${id}`, 'bug-report.zip')} />
          {d.hasPicture ? <Shot id={id} /> : <><Txt color="muted">No picture was sent.</Txt>{d.context.pictureNote ? <Txt v="small" color="muted">{d.context.pictureNote}</Txt> : null}</>}
          <Card>
            <Fact name="Page" value={d.path} />
            <Fact name="Person" value={d.userName ?? d.userId} />
            <Fact name="Contact" value={d.contact} />
            <Fact name="Restaurant" value={d.restaurantName} />
            <Fact name="Version" value={d.release} />
            <Fact name="Screen" value={d.context.screen} />
            <Fact name="Device" value={d.context.device} />
            {d.context.online === false && <Badge text="Was offline" tone="warning" icon="cloud-offline-outline" />}
          </Card>
          <Lines title="Browser or app errors" rows={d.context.errors.map((e) => [time(e.at), e.message, e.stack].filter(Boolean).join('\n'))} />
          <Lines title="Failed requests" rows={d.context.requests.map((r) => [time(r.at), `${r.method} ${r.path}  ${r.status || '—'}`, r.requestId].filter(Boolean).join('\n'))} />
          <Lines title="Matching server errors" rows={d.serverErrors.map((e) => [time(e.lastSeenAt), `${e.method ?? ''} ${e.route ?? ''} ${e.statusCode ?? ''} (${e.matchedBy})`, e.message, e.stack].filter(Boolean).join('\n'))} />
          <Lines title="Pages opened before" rows={d.context.pages.map((p) => `${time(p.at)}  ${p.path}`)} />
          <Card><Segments<BugStatus> label="Status" value={d.status} options={(Object.keys(BUG_STATUS_LABEL) as BugStatus[]).map((s) => ({ id: s, label: BUG_STATUS_LABEL[s] }))} onChange={(status) => { if (!busy && status !== d.status) void save('status', { status, notes: d.notes ?? '' }); }} /></Card>
          <Card>
            <Field label="Notes" hint="Only super admins and Claude see these." value={notes} onChangeText={setNotes} multiline maxLength={4000} style={{ minHeight: 110, textAlignVertical: 'top' }} />
            <Button kind="soft" title="Save notes" busy={busy === 'notes'} disabled={!!busy || notes === (d.notes ?? '')} onPress={() => void save('notes', { status: d.status, notes }).then((ok) => { if (ok) clear(); })} />
          </Card>
          {file.sheet}
        </>
      )}
    </Screen>
  );
}

const Fact = ({ name, value }: { name: string; value?: string | null }) => (value ? <View><Txt v="small" color="muted">{name}</Txt><Txt translate="no" selectable>{value}</Txt></View> : null);

function Lines({ title, rows }: { title: string; rows: string[] }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <Txt v="heading">{title}</Txt>
      {!rows.length ? <Txt v="small" color="muted">None recorded.</Txt> : (
        <>
          {open && rows.map((r, i) => <View key={i} style={{ backgroundColor: c.sunken, borderRadius: radius.sm, padding: space.sm }}><Txt v="small" translate="no" selectable>{r}</Txt></View>)}
          <Button kind="plain" icon={open ? 'chevron-up' : 'chevron-down'} title={open ? 'Hide' : `Show ${rows.length}`} onPress={() => setOpen(!open)} />
        </>
      )}
    </Card>
  );
}

/** The picture can show private things: it is kept in memory and never written on the phone. */
function Shot({ id }: { id: string }) {
  const { c } = useTheme();
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ratio, setRatio] = useState(0.5);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let on = true;
    bytesOf(`/api/platform/bugs/${id}/screenshot`).then((b) => {
      let s = '';
      for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
      if (on) setSrc(`data:image/jpeg;base64,${btoa(s)}`);
    }, (e) => { if (on) setError(saidBy(e)); });
    return () => { on = false; };
  }, [id, turn]);
  if (error) return <Card><Txt color="danger">{error}</Txt><Button kind="outline" icon="refresh" title="Try again" onPress={() => { setError(null); setTurn(turn + 1); }} /></Card>;
  if (!src) return <Skeleton count={1} height={260} />;
  return (
    <Image source={{ uri: src }} cachePolicy="none" contentFit="contain" accessible accessibilityLabel="Picture sent with the report" onLoad={(e) => { if (e.source.height) setRatio(e.source.width / e.source.height); }}
      style={{ width: '100%', aspectRatio: ratio, borderRadius: radius.md, backgroundColor: c.sunken }} />
  );
}
