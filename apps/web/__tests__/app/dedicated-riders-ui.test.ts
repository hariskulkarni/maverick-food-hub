/** What each side reads on the way to a dedicated rider. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({}) }));

import { DedicatedRidersClient } from '@/app/admin/riders/dedicated-riders-client';
import { RiderSignupForm } from '@/app/(customer)/signup/rider/form';
import { InstallGuide } from '@/app/(customer)/rider-app/install-guide';

const rider = { id: 'r1', name: 'Ravi', phone: null, isOnline: true, rating: 5, totalDeliveries: 0, vehicleType: null, vehicleNumber: null, approvedAt: null, own: true };
const roster = (mode: 'FLEET_ONLY' | 'DEDICATED_FIRST', riders: (typeof rider)[], asked: { ending: string; at: string }[]) =>
  renderToStaticMarkup(createElement(DedicatedRidersClient, { initialRiders: riders, initialAsked: asked, initialDispatch: { riderDispatchMode: mode, fleetFallbackMinutes: 5 } }));

describe('the restaurant page', () => {
  const NOTICE = 'dedicated riders get none of your orders';
  const asked = [{ ending: '0099', at: '2027-01-02T10:00:00Z' }];

  it('warns on Fleet only once there is a rider or a question', () => {
    expect(roster('FLEET_ONLY', [rider], [])).toContain(NOTICE);
    expect(roster('FLEET_ONLY', [], asked)).toContain(NOTICE);
    expect(roster('FLEET_ONLY', [], [])).not.toContain(NOTICE);
    expect(roster('DEDICATED_FIRST', [rider], asked)).not.toContain(NOTICE);
  });

  it('offers Remove only for a rider of this restaurant, not of another one in the group', () => {
    expect(roster('DEDICATED_FIRST', [rider], [])).toMatch(/Remove\s*<\/button>/);
    expect(roster('DEDICATED_FIRST', [{ ...rider, own: false }], [])).not.toMatch(/Remove\s*<\/button>/);
  });

  it('lists only the last digits of an asked number', () => {
    expect(roster('DEDICATED_FIRST', [], asked)).toContain('•••• 0099');
  });
});

it('the application names both ways to ride and the rule for the number', () => {
  const html = renderToStaticMarkup(createElement(RiderSignupForm, { restaurants: [], agreement: null, children: null }));
  for (const text of ['Fleet rider:', 'Dedicated rider:', 'no Flavrly account yet']) expect(html).toContain(text);
});

it('the install guide puts the agreement before the download', () => {
  const html = renderToStaticMarkup(createElement(InstallGuide, { apkUrl: '#agreement', sizeLabel: null, sha256: null, versionName: null }));
  expect(html).toMatch(/Step 1.*Accept the rider agreement, then download.*First read the rider agreement/);
});
