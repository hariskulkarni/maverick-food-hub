/**
 * The live feed of the server (/api/events?channel=changes): one connection for the whole app, open while a screen that
 * listens is in front. The server decides what this login may hear. An event says only what kind of thing changed; the
 * screen then loads again. Without the feed nothing breaks: the screens' own timers go on.
 */
import { AppState } from 'react-native';
import { API_BASE, restaurantHeader, USER_AGENT } from './api';
import type { Topic } from './use-load';

interface Listener { topics: Topic[]; run: (since: number) => void; soon?: ReturnType<typeof setTimeout> }
const listeners = new Set<Listener>();
/** Several events close together become one load. */
const SOON_MS = 200;
/** The server sends a sign of life every 15 seconds. A phone that changed networks is otherwise never told that the connection is gone. */
const SILENT_MS = 40_000;
/** Going from one screen to the next keeps the connection. */
const LINGER_MS = 10_000;

/** `null`: anything may have changed. */
function tell(topics: Topic[] | null) {
  const since = Date.now();
  for (const l of listeners) {
    if (l.soon || (topics && !topics.some((t) => l.topics.includes(t)))) continue;
    l.soon = setTimeout(() => { l.soon = undefined; l.run(since); }, SOON_MS);
  }
}
/** This phone changed something: what is in front and shows it loads again. */
export const changed = (...topics: Topic[]) => tell(topics);

let connection: AbortController | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let linger: ReturnType<typeof setTimeout> | undefined;
let fails = 0;
/** The feed is running, so the timers of the screens are only a safety net. */
let running = false;
export const isLive = () => running;
/** The server has no feed for this login. Asking again changes nothing until somebody else signs in. */
let refused = false;

function stop() {
  clearTimeout(retry);
  retry = undefined;
  connection?.abort();
  connection = null;
  running = false;
}
function start() {
  if (!connection && !retry && !refused && listeners.size && AppState.currentState === 'active') void listen();
}

async function listen() {
  const mine = (connection = new AbortController());
  let silent: ReturnType<typeof setTimeout> | undefined;
  const alive = () => { clearTimeout(silent); silent = setTimeout(() => mine.abort(), SILENT_MS); };
  let signedOut = false;
  try {
    alive();
    const res = await fetch(`${API_BASE}/api/events?channel=changes`, {
      credentials: 'include', headers: { Accept: 'text/event-stream', 'User-Agent': USER_AGENT, ...restaurantHeader() }, signal: mine.signal,
    });
    if (connection === mine) refused = res.status === 403;
    signedOut = res.status === 401;
    const reader = res.ok ? res.body?.getReader() : undefined;
    if (!reader) throw new Error('no stream');
    if (connection === mine) running = true;
    // What happened while nobody listened is not sent again.
    tell(null);
    const text = new TextDecoder();
    let line = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      fails = 0;
      alive();
      const lines = (line + text.decode(value, { stream: true })).split('\n');
      line = lines.pop() ?? '';
      const topics = lines.filter((l) => l.startsWith('data:')).map(topicOf);
      if (topics.length && connection === mine) tell(topics.flat());
    }
  } catch { /* offline, silent, refused, or stopped */ }
  clearTimeout(silent);
  if (connection !== mine) return;
  connection = null;
  running = false;
  if (!refused && !signedOut && listeners.size) retry = setTimeout(() => { retry = undefined; start(); }, Math.min(60_000, 1000 * 2 ** fails++));
}

function topicOf(line: string): Topic[] {
  try { return [(JSON.parse(line.slice(5)) as { topic: Topic }).topic]; } catch { return []; }
}

/** Calls `run` soon after a change of one of these topics, until the returned function is called. */
export function onChange(topics: Topic[], run: (since: number) => void): () => void {
  const l: Listener = { topics, run };
  listeners.add(l);
  clearTimeout(linger);
  start();
  return () => {
    listeners.delete(l);
    clearTimeout(l.soon);
    if (!listeners.size) linger = setTimeout(() => { if (!listeners.size) stop(); }, LINGER_MS);
  };
}

/** After signing out, or for another restaurant. */
export function restartLive() {
  stop();
  refused = false;
  fails = 0;
  start();
}

AppState.addEventListener('change', (s) => {
  if (s !== 'active') stop();
  else { fails = 0; start(); }
});
