/** Who is signed in. Agent A fills in the provider; this shape is fixed. */
import { createContext, useContext } from 'react';

export type StaffRole = 'ADMIN' | 'SUPER_ADMIN' | 'ADMIN_ASSIST' | 'DEVELOPER' | 'QA' | 'GUEST';
export interface Me {
  id: string; name: string | null; email: string | null; role: StaffRole;
  /** Capabilities of a platform account (server/permissions.ts). Empty for a restaurant admin. */
  can: string[];
  /** Restaurants of a restaurant admin; the active one is what the server uses for the next calls. */
  restaurants: { id: string; name: string; branches: { id: string; name: string }[] }[];
  activeRestaurantId: string | null;
}
export interface Session {
  me: Me | null;
  ready: boolean;
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
  setActiveRestaurant: (id: string) => Promise<void>;
}
export const SessionContext = createContext<Session>({ me: null, ready: false, reload: async () => {}, signOut: async () => {}, setActiveRestaurant: async () => {} });
export const useSession = () => useContext(SessionContext);
export const isPlatform = (m: Me | null) => !!m && m.role !== 'ADMIN';
