import { ChallengeList } from '@/components/coupons/challenges';

export default function RestaurantChallenges() {
  return <ChallengeList path="/api/app/admin/challenges" />;
}
