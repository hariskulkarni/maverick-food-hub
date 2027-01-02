/** The restaurant's page and kitchen settings, in one answer. */
import type { KitchenSettings } from '@/lib/kitchen';
import { useOwn, type Choice } from '@/lib/settings';
import type { Config, PageCategory } from '@/lib/storefront';

export interface StorefrontPage {
  restaurantId: string; name: string; slug: string; url: string; logoUrl: string | null; coverImageUrl: string | null; config: Config; categories: PageCategory[]; kitchen: KitchenSettings;
  choices: Record<'width' | 'height' | 'fit' | 'position' | 'logoFit' | 'logoShape', Choice[]>;
}
export const STOREFRONT = '/api/app/admin/storefront';
export const useStorefront = () => useOwn<StorefrontPage>(STOREFRONT);
