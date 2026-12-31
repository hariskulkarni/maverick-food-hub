import { PhoneCall } from 'lucide-react';

/** Marks an order that staff took over the phone. */
export function PhoneBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 font-sans text-[11px] font-medium tracking-normal text-primary">
      <PhoneCall className="size-3" aria-hidden /> Phone
    </span>
  );
}
