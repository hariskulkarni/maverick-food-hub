/** The guided setup as GET /api/app/admin/settings/setup sends it. */
import { useOwn } from '@/lib/settings';
import type { PresetValues } from '@/lib/settings-rules';

export type StepKey = 'profile' | 'legal' | 'branches' | 'menu' | 'delivery' | 'staff' | 'payments' | 'notifications' | 'storefront' | 'golive';
export interface Check { key: string; label: string; required: boolean; ok: boolean; detail: string; step: StepKey }
export interface Setup {
  restaurant: { slug: string; name: string; status: string; legalName: string | null; gstin: string | null; pan: string | null; contactPhone: string | null; contactEmail: string | null; commissionPct: number; paymentFeePct: number; settlementCycle: string };
  branches: { id: string; name: string; isActive: boolean; latitude: number | null; longitude: number | null; zones: { id: string }[] }[];
  menu: { itemCount: number; availableCount: number }; integrations: { provider: string; title: string; status: string }[];
  progress: { steps: Record<StepKey, 'todo' | 'done' | 'skipped'>; currentStep: StepKey; percent: number; completedAt: string | null; dismissedAt: string | null; started: boolean };
  readiness: { checks: Check[]; ready: boolean; requiredFailing: number };
  qr: { url: string; image: string } | null; site: string; stepList: { key: StepKey; title: string; summary: string; skippable: boolean }[];
  menuTemplates: { id: string; title: string; blurb: string; items: { category: string; name: string; price: number; isVeg: boolean }[] }[];
  deliveryPresets: { id: string; title: string; summary: string; values: PresetValues }[];
}
export const SETUP = '/api/admin/onboarding';
export const useSetup = () => useOwn<Setup>('/api/app/admin/settings/setup');
export const CHECK_ICON = (c: Check) => (c.ok ? { icon: 'checkmark-circle', tone: 'success' } : c.required ? { icon: 'alert-circle', tone: 'danger' } : { icon: 'warning-outline', tone: 'warning' }) as { icon: 'checkmark-circle' | 'alert-circle' | 'warning-outline'; tone: 'success' | 'danger' | 'warning' };
