import { Fragment, type ReactNode } from 'react';

/**
 * Put this around {children} that sit directly in an HTML element of a layout.
 *
 * The page can arrive after its layout. When React meets a part that is not there yet as the direct child of an
 * element, it starts that element again, but it has already stepped inside it in the served page. The element then
 * seems to be missing: error 418, and the whole page is drawn again. A keyed fragment in between is what starts again
 * instead. The key matters: without one the server leaves the fragment out. Not Suspense: that would send the page
 * before its status is known, so a missing page would answer 200.
 */
export function PageSlot({ children }: { children: ReactNode }) {
  return <Fragment key="page">{children}</Fragment>;
}
