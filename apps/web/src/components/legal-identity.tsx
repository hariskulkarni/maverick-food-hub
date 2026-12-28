import { legalLines } from '@/lib/legal';

/** Who runs the platform, from configuration. Renders nothing until something is configured. */
export function LegalIdentity({ className = 'mt-3' }: { className?: string }) {
  const lines = legalLines();
  if (lines.length === 0) return null;
  return (
    <dl className={`${className} space-y-1 text-sm text-muted-foreground`}>
      {lines.map((l) => (
        <div key={l.label}>
          <dt className="inline font-medium text-foreground">{l.label}: </dt>
          <dd className="inline whitespace-pre-line">{l.value}</dd>
        </div>
      ))}
    </dl>
  );
}
