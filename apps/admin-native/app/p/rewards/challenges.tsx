import { ChallengeList } from '@/components/coupons/challenges';

export default function PlatformChallenges() {
  return <ChallengeList path="/api/app/admin/rewards/challenges" manage />;
}
