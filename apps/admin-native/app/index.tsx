import { Redirect } from 'expo-router';
import { isPlatform, useSession } from '@/lib/session';

export default function Index() {
  const { me } = useSession();
  return <Redirect href={!me ? '/sign-in' : isPlatform(me) ? '/p/home' : '/r/home'} />;
}
