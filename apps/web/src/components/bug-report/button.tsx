'use client';
/**
 * "Report a bug" on every page: a small tab on the right edge, away from the bottom bars and pay buttons.
 * On tap it takes the picture first and then opens the form. The form and the picture library load on tap.
 */
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Bug, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { bugLog, logPage, watchRequests } from '@/lib/bug-log';
import type { BugReportSheet } from './sheet';

type Opened = { Sheet: typeof BugReportSheet; picture: Blob | null; log: ReturnType<typeof bugLog>; path: string };

export function BugReportButton() {
  const path = usePathname() ?? '/';
  const ref = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState<Opened | null>(null);

  useEffect(watchRequests, []);
  useEffect(() => logPage(path), [path]);

  // An open dialog closes when it sees a press outside it. The dialog is what the picture must show.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const stay = (e: Event) => { e.stopPropagation(); if (e.type === 'mousedown') e.preventDefault(); };
    const events = ['pointerdown', 'mousedown', 'touchstart'] as const;
    events.forEach((n) => el.addEventListener(n, stay));
    return () => events.forEach((n) => el.removeEventListener(n, stay));
  }, [opened]);

  async function open() {
    const log = bugLog();
    const at = window.location.pathname;
    setBusy(true);
    try {
      const [{ BugReportSheet: Sheet }, picture] = await Promise.all([
        import('./sheet'),
        import('./capture').then((c) => c.takePicture()).catch(() => null),
      ]);
      setOpened({ Sheet, picture, log, path: at });
    } catch {
      toast.error('The report form could not open. Check your connection, reload the page and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (opened) return <opened.Sheet picture={opened.picture} log={opened.log} path={opened.path} onClose={() => setOpened(null)} />;
  return (
    <button
      ref={ref}
      type="button"
      data-bug-ui
      onClick={open}
      disabled={busy}
      aria-label="Report a bug"
      title="Report a bug"
      className="pointer-events-auto fixed right-0 top-[38%] z-[65] grid h-11 w-6 place-items-center rounded-l-md border border-r-0 bg-card/90 text-muted-foreground shadow-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring print:hidden"
    >
      {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Bug className="size-3.5" aria-hidden />}
    </button>
  );
}
