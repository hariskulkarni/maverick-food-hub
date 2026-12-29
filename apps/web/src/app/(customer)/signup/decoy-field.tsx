import type { Ref } from 'react';

/** Invisible to people and screen readers; form bots fill it in (server/http/signup-guard.ts). */
export function DecoyField({ ref }: { ref: Ref<HTMLInputElement> }) {
  return (
    <div aria-hidden="true" className="absolute -left-[9999px] size-px overflow-hidden">
      <input ref={ref} type="text" name="faxNumber" tabIndex={-1} autoComplete="off" defaultValue="" />
    </div>
  );
}
