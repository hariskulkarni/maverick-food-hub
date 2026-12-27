import { AlertTriangle, CheckCircle2, Clock, RefreshCw, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button, type ButtonProps } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type Tone = 'success' | 'warning' | 'destructive' | 'muted';
const ICON = { success: CheckCircle2, warning: AlertTriangle, destructive: XCircle, muted: Clock };
const COLOR: Record<Tone, string> = {
  success: 'text-success', warning: 'text-warning', destructive: 'text-destructive', muted: 'text-muted-foreground',
};

/** Colour sits on the icon and the words stay in ink: our green and amber are too light for small text. */
export function StatusBadge({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  const Icon = ICON[tone];
  return (
    <Badge variant={tone} className="gap-1 text-foreground">
      <Icon className={`size-3.5 shrink-0 ${COLOR[tone]}`} aria-hidden /> {children}
    </Badge>
  );
}

/** Blocks a second press without `disabled`, which would drop keyboard focus to the top of the page. */
export function BusyButton({ busy, onClick, className, ...props }: ButtonProps & { busy: boolean }) {
  return <Button {...props} aria-disabled={busy || undefined} onClick={busy ? (e) => e.preventDefault() : onClick} className={cn('h-11 aria-disabled:cursor-not-allowed aria-disabled:opacity-50', className)} />;
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
      <span className="flex min-w-0 items-start gap-2">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden /> {message}
      </span>
      <Button variant="outline" className="h-11" onClick={onRetry}><RefreshCw /> Try again</Button>
    </div>
  );
}
