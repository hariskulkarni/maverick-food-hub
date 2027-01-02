/** The restaurant's settings for every settings screen: one answer of the server, changed in the place where it is shown. */
import { api } from './api';
import { useSession } from './session';
import { useLoad } from './use-load';

export interface Choice { id: string; label: string; sub?: string }
export interface Branch {
  id: string; name: string; isActive: boolean; phone: string | null; line1: string; city: string; state: string | null; postalCode: string; country: string | null;
  latitude: number | null; longitude: number | null; /** Delivery is refused: no pin and no zone. */ noDelivery: boolean;
  serviceRadiusKm: number; taxRatePct: number; baseDeliveryFee: number; perKmDeliveryFee: number; packagingFee: number; hours: { dayOfWeek: number; openMin: number; closeMin: number }[];
  fssaiLicenseNumber: string | null; fssaiLicenseType: string | null; fssaiLicenseHolder: string | null; fssaiLicenseAddress: string | null;
  fssaiIssuedOn: string | null; fssaiRenewedOn: string | null; fssaiExpiresOn: string | null; fssaiCheckedOn: string | null; fssaiLicenseImageUrl: string | null; fssaiLicenseNotes: string | null;
  licence: { state: 'none' | 'unchecked' | 'valid' | 'expiring' | 'expired'; label: string; needsAttention: boolean }; counts: { menuItems: number; orders: number; riders: number };
}
/** Only what these screens change; the rest of the page's settings travels along untouched. */
export interface Storefront {
  hero: { width: string; height: string; imageFit: string; imagePosition: string }; branding: { accentColor: string; logoDisplay: { fit: string; shape: string; padding: number; background: string } };
  theme: { secondaryColor: string }; announcement: { enabled: boolean; text: string };
}
export interface Settings {
  site: string;
  restaurant: { slug: string; name: string; tagline: string | null; description: string | null; cuisine: string | null; contactEmail: string | null; contactPhone: string | null; logoUrl: string | null; coverImageUrl: string | null };
  storefront: Storefront; choices: Record<'heroWidth' | 'heroHeight' | 'heroFit' | 'heroPosition' | 'logoFit' | 'logoShape', Choice[]>;
  orderFlow: {
    autoAcceptOrders: boolean; scheduledOrdersEnabled: boolean; selfPickupEnabled: boolean; dineInEnabled: boolean; allowFreebies: boolean;
    reservationDeposit: number; reservationDiscountPct: number; reservationDurationMin: number;
  };
  branches: Branch[];
}

const SETTINGS = '/api/app/admin/settings';
/** `part` of the query is not read by the server: it keeps the kept answers of two restaurants apart. */
export const useOwn = <T>(path: string) => { const id = useSession().me?.activeRestaurantId; return useLoad<T>(id ? `${path}?restaurant=${id}` : null); };
export const useSettings = () => useOwn<Settings>(SETTINGS);
export function useBranch(id: string | undefined) {
  const load = useSettings();
  return { load, branch: load.data?.branches.find((b) => b.id === id) };
}

/** The server replaces the whole page setup at once, so the change goes into what is saved now, not into what this phone read earlier. */
export async function saveStorefront(change: (s: Storefront) => Storefront) {
  const now = await api<Settings>(SETTINGS);
  await api('/api/admin/storefront', { method: 'PATCH', json: { config: change(now.storefront) } });
}
