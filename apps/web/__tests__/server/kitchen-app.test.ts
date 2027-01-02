/** The Flavrly Kitchen app, the parts without a database: host, device label, how long a tablet stays signed in. */
import { describe, expect, it } from 'vitest';
import { describeUserAgent } from '@/app/(customer)/profile/security/ua';
import { isStaffPath } from '@/server/hosts';
import { appSessionEnd } from '@/server/sessions';

describe('Flavrly Kitchen app', () => {
  it('has its download page on the staff host', () => {
    expect(['/download/kitchen-app', '/download/admin-app'].map(isStaffPath)).toEqual([true, true]);
    expect(isStaffPath('/rider-app')).toBe(false);
  });
  it('is named in the list of sessions', () => {
    expect(describeUserAgent('FlavrlyKitchen/1.0.0 (Android 15; Galaxy Tab A9)')).toBe('Flavrly Kitchen app on Galaxy Tab A9 (Android 15)');
    expect(describeUserAgent('FlavrlyAdmin/1.0.0 (Android 15; Pixel 9)')).toBe('Flavrly Admin app on Pixel 9 (Android 15)');
  });
  it('a tablet lives by its last request, the admin app by its last unlock', () => {
    const day = (n: number) => new Date(Date.UTC(2027, 0, 1 + n));
    const s = { createdAt: day(0), signedInAt: day(0), usedAt: day(0), lastSeenAt: day(40) };
    expect(appSessionEnd({ ...s, client: 'kitchen-app' })).toEqual(day(70));
    expect(appSessionEnd({ ...s, client: 'kitchen-app', lastSeenAt: day(80) })).toEqual(day(90));
    expect(appSessionEnd({ ...s, client: 'admin-app' })).toEqual(day(7));
  });
});
