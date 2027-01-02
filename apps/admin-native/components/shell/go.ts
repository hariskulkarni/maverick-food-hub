import { usePathname, useRouter } from 'expo-router';
import { areasFor } from '@/lib/areas';
import { useSession } from '@/lib/session';

/** Opens an area from anywhere. A tab is gone back to, so a second set of tabs never lies above the first. */
export function useGo() {
  const router = useRouter();
  const path = usePathname();
  const { me } = useSession();
  return (to: string) => {
    if (to === path) return;
    const tabs = me ? areasFor(me).filter((a) => a.tab).map((a) => a.to) : [];
    if (tabs.includes(to) && !tabs.includes(path)) router.dismissTo(to);
    else router.navigate(to);
  };
}
