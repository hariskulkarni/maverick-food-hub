/** What the dashboard's "Get your restaurant live" checklist shows, for the website and the staff app. */
import type { OnboardingState } from '@/server/onboarding';
import { ONBOARDING_STEPS } from './steps';

/** Null once the owner hid it. */
export function setupChecklist({ progress, readiness }: OnboardingState) {
  if (progress.dismissedAt) return null;
  const failing = readiness.checks.filter((c) => c.required && !c.ok).map(({ key, label, detail, step }) => ({ key, label, detail, step }));
  const remaining = progress.completedAt ? [] : ONBOARDING_STEPS
    .filter((s) => s.key !== 'golive' && progress.steps[s.key] !== 'done' && !failing.some((c) => c.step === s.key))
    .map(({ key, title, summary }) => ({ key, title, summary, skipped: progress.steps[key] === 'skipped' }));
  return { complete: !!progress.completedAt, percent: progress.percent, failing, remaining };
}
