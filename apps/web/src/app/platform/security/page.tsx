import { Shield } from 'lucide-react';
import { loadPlatformSecurity } from '@/server/platform-security';
import { requireSuperAdmin } from '@/server/tenancy';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { SecurityClient } from './security-client';
import { DiscoveryRadiusClient } from './discovery-radius-client';
import { OtpModeClient } from './otp-mode-client';
import { DataRetentionClient } from './data-retention-client';

export const metadata = { title: 'Platform · Security' };
export const dynamic = 'force-dynamic';

export default async function PlatformSecurityPage() {
  await requireSuperAdmin();
  const { totpEnabled, allowlist, lockoutMinutes, discovery, otpMode, otpDemo, retentionOn, retentionRows, recentFailures } = await loadPlatformSecurity();

  return (
    <div className="p-4 sm:p-6 max-w-7xl space-y-6">
      <header>
        <h1 className="display text-3xl font-semibold flex items-center gap-2">
          <Shield className="size-7 text-primary" /> Platform security
        </h1>
        <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
          Two-factor authentication, IP allowlist, and login-lockout policy for the super-admin account.
        </p>
      </header>

      <SecurityClient
        initial={{ totpEnabled, allowlist, lockoutMinutes }}
      />

      <DiscoveryRadiusClient initial={discovery} />

      {otpDemo && <OtpModeClient initial={{ mode: otpMode }} />}

      <DataRetentionClient enabled={retentionOn} rows={retentionRows} />

      <section>
        <h3 className="font-semibold mb-3">Recent failed logins</h3>
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b">
                <tr>
                  <th className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wider text-muted-foreground">When</th>
                  <th className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wider text-muted-foreground">Reason</th>
                  <th className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wider text-muted-foreground">Actor</th>
                  <th className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wider text-muted-foreground">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {recentFailures.length === 0 && (
                  <tr><td colSpan={4} className="px-4 py-10 text-center text-muted-foreground">No failed logins recorded.</td></tr>
                )}
                {recentFailures.map((row) => {
                  return (
                    <tr key={row.id}>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {new Date(row.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={row.reason === 'locked_out' ? 'destructive' : 'muted'}>{row.reason}</Badge>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono">{row.who}</td>
                      <td className="px-4 py-3 text-xs font-mono">{row.ip}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
