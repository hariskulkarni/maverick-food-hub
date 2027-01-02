export interface Member { id: string; name: string | null; email: string | null; role: string; isOwner: boolean; suspended: boolean }
export interface Team { name: string; signInUrl: string; branches: { id: string; name: string; isActive: boolean }[]; staff: Member[] }
export const roleName = (role: string) => (role === 'ADMIN' ? 'Manager' : 'Kitchen');
export const ROLES = [
  { id: 'KITCHEN' as const, title: 'Kitchen staff', can: ['See new orders the moment they arrive', 'Accept, mark ready and hand over to riders', 'Mark dishes sold out'], cannot: ['Change prices, menu or settings', 'See payouts or reports'] },
  { id: 'ADMIN' as const, title: 'Manager', can: ['Everything kitchen staff can do', 'Change menu, prices, offers and settings', 'See reports and payouts'], cannot: ['Remove the owner', 'Change or remove another manager'] },
];
