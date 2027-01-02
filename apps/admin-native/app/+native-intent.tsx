import { openLink } from '@/lib/open-link';

/** A link never goes straight to a screen: it waits for the sign-in and the app lock (see Shell in _layout). */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  openLink(path);
  return initial ? '/' : null;
}
