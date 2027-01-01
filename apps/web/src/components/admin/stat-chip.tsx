/** One number on a tinted card. Only the icon takes the tone: toned text on its own tint is below 4.5:1. */
const TONE = {
  primary: ['bg-primary/10 border-primary/30', 'text-primary'],
  success: ['bg-success/10 border-success/30', 'text-success'],
  warning: ['bg-warning/10 border-warning/30', 'text-warning'],
  muted: ['bg-muted border-border', 'text-muted-foreground'],
} as const;

export function StatChip({ icon: Icon, label, value, tone, hint }: {
  icon: React.ComponentType<{ className?: string }>; label: string; value: number | string; tone: keyof typeof TONE; hint?: string;
}) {
  const [card, icon] = TONE[tone];
  return (
    <div className={`flex items-center gap-3 rounded-xl border px-4 py-2.5 ${card}`} title={hint}>
      <Icon className={`size-5 shrink-0 ${icon}`} />
      <div>
        <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
        <div className="font-bold text-xl leading-tight text-foreground">{value}</div>
      </div>
    </div>
  );
}
