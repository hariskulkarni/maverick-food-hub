export interface Groups { groups: { id: string; name: string; slug: string; status: string; children: { id: string; name: string; slug: string; status: string }[] }[]; eligibleParents: { id: string; name: string; slug: string }[] }
export interface BranchLicence { id: string; name: string; fssaiLicenseNumber: string | null; fssaiExpiresOn: string | null; fssaiCheckedOn: string | null; fssaiLicenseImageUrl: string | null; fssaiIssue: string | null }
export interface RestaurantSetup {
  restaurant: {
    id: string; slug: string; name: string; tagline: string | null; cuisine: string | null; status: string; approvedAt: string | null; deletedAt: string | null; commissionPct: string;
    parentId: string | null; parent: { id: string; name: string } | null; children: { id: string }[]; branches: BranchLicence[];
    members: { user: { id: string; name: string | null; email: string | null; role: string } }[]; integrations: { provider: string; status: string; lastTestedAt: string | null }[];
  };
  hasMoneyRecords: boolean;
}
