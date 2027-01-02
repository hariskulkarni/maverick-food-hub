/** What somebody typed but did not send yet. It survives leaving the screen; memory only, so closing the app forgets it. */
import { useState } from 'react';
import { useSession } from './session';

const drafts = new Map<string, string>();

/** Kept per account and restaurant: the next person on this phone never sees it. */
export function useDraft(key: string, first = ''): [string, (text: string) => void, () => void] {
  const { me } = useSession();
  const id = `${me?.id}:${me?.activeRestaurantId}:${key}`;
  const [, draw] = useState(0);
  const set = (text: string | undefined) => {
    if (text === undefined) drafts.delete(id); else drafts.set(id, text);
    draw((n) => n + 1);
  };
  return [drafts.get(id) ?? first, set, () => set(undefined)];
}
