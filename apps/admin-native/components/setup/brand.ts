import type { BrandText } from './brand-form';

export interface Brand {
  id: string; slug: string; name: string; tagline: string | null; description: string | null; logoUrl: string | null; coverImageUrl: string | null; contactEmail: string | null; contactPhone: string | null; status: string;
  cuisineCount?: number; lifetimeRevenue?: number; lifetimeOrders?: number;
}
export const brandLook = (status: string): { label: string; tone: 'success' | 'warning' | 'danger' } =>
  status === 'ACTIVE' ? { label: 'Active', tone: 'success' } : status === 'PENDING' ? { label: 'Waiting', tone: 'warning' } : { label: 'Switched off', tone: 'danger' };
export const brandText = (b: Brand): BrandText => ({ name: b.name, slug: b.slug, tagline: b.tagline ?? '', description: b.description ?? '', logoUrl: b.logoUrl ?? '', coverImageUrl: b.coverImageUrl ?? '', contactEmail: b.contactEmail ?? '', contactPhone: b.contactPhone ?? '' });
