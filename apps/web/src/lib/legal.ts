import { brand } from '@/lib/brand';

const value = (v: string | undefined): string | null => (v ?? '').trim() || null;

/**
 * Who runs the platform. Every field is null until it is configured: pages leave the line out
 * and never show a guess.
 */
export const legal = {
  name: value(process.env.NEXT_PUBLIC_LEGAL_NAME),
  address: value(process.env.NEXT_PUBLIC_LEGAL_ADDRESS),
  supportPhone: brand.supportPhone,
  grievanceName: value(process.env.NEXT_PUBLIC_GRIEVANCE_NAME),
  grievanceDesignation: value(process.env.NEXT_PUBLIC_GRIEVANCE_DESIGNATION)
} as const;

export type LegalIdentity = { [K in keyof typeof legal]: string | null };

/** The configured identity as label/value lines, in display order. */
export function legalLines(l: LegalIdentity = legal): { label: string; value: string }[] {
  const officer = l.grievanceName && [l.grievanceName, l.grievanceDesignation].filter(Boolean).join(', ');
  return [
    { label: 'Legal name', value: l.name },
    { label: 'Registered address', value: l.address },
    { label: 'Phone', value: l.supportPhone },
    { label: 'Grievance officer', value: officer }
  ].filter((line): line is { label: string; value: string } => Boolean(line.value));
}

/** The date shown on the terms, privacy and refund pages. Change it when their meaning changes. */
export const POLICIES_UPDATED = '28 December 2026';
