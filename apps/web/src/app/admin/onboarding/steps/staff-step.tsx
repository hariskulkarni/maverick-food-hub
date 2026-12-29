'use client';
import { Button } from '@/components/ui/button';
import { StepFrame } from '../parts';
import type { StepProps } from '../wizard-client';
import { TeamManager } from '../../team/team-manager';

export function StaffStep({ data, complete, refresh }: StepProps) {
  return (
    <StepFrame
      title="Staff & roles"
      intro="Give each person their own login instead of sharing yours. You can add, change or remove people any time under Team."
      why="Orders ring on every logged-in kitchen screen, so nothing is missed when you are away. Separate logins also mean the activity log shows who changed what."
      example={<>Add <b>Ravi Kumar · ravi.kitchen@spicegarden.in · Kitchen staff</b>. They sign in at your staff link with the one-time password, set up two-step verification, and see only the kitchen screens.</>}
    >
      <TeamManager slug={data.restaurant.slug} branches={data.branches} staff={data.staff} onChanged={refresh} />

      <div className="flex justify-end">
        <Button onClick={complete}>{data.staff.length > 1 ? 'Continue' : 'Continue without staff'}</Button>
      </div>
    </StepFrame>
  );
}
