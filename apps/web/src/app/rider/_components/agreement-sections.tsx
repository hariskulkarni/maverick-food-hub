import type { AgreementText } from '@/lib/rider-consent';

/** Sections of the rider agreement. The text is already in the reader's language. */
export function AgreementSections({ sections }: { sections: AgreementText['sections'] }) {
  return sections.map((s) => (
    <section key={s.title} className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
      <h2 className="font-semibold">{s.title}</h2>
      <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">
        {s.points.map((p) => <li key={p}>{p}</li>)}
      </ul>
    </section>
  ));
}
