/** The challenges screen: who gets which buttons, and that every control has a name a screen reader can say. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));
// The real dialog renders into a portal, which static markup leaves out.
vi.mock('@/components/ui/dialog', () => {
  const Pass = ({ children }: any) => createElement('div', null, children);
  return { Dialog: Pass, DialogContent: Pass, DialogDescription: Pass, DialogHeader: Pass, DialogTitle: Pass };
});

import { ChallengeEditor } from '@/app/admin/challenges/challenge-editor';
import { ChallengesClient, type Challenge } from '@/app/admin/challenges/challenges-client';

const challenge = (over: Partial<Challenge> = {}): Challenge => ({
  id: 'c1', name: 'Five orders', description: null, type: 'ORDER_COUNT', target: 5, window: 'LIFETIME', minOrderValue: null,
  rewardType: 'FIXED_OFF', rewardValue: '100', rewardMaxDiscount: null, rewardValidityDays: 30,
  validFrom: '2026-12-01T00:00:00.000Z', validTo: null, priority: 0, isActive: true, perCustomerLimit: 1, phoneVerifiedOnly: true,
  totalLimit: null, totalIssued: 0, brandId: null, restaurantId: null, restaurant: null, brand: null, lifecycle: 'active',
  counters: { totalIssued: 0, completedCount: 0, participantCount: 0 }, ...over
});
const list = (canManage: boolean, challenges: Challenge[]) =>
  renderToStaticMarkup(createElement(ChallengesClient, { challenges, rewardsThisMonth: 0, canManage }));

describe('challenge list', () => {
  it('only a manager gets create, edit and pause', () => {
    const manager = list(true, [challenge()]);
    for (const text of ['New challenge', 'aria-label="Edit Five orders"', 'aria-label="Pause Five orders"', 'All restaurants']) expect(manager).toContain(text);
    const restaurant = list(false, [challenge()]);
    for (const text of ['New challenge', 'aria-label="Edit', 'aria-label="Pause']) expect(restaurant).not.toContain(text);
  });

  it('a platform challenge on a restaurant page tells where it runs, and no totals', () => {
    const html = list(false, [challenge({ counters: null })]);
    expect(html).toContain('All restaurants');
    for (const text of ['in progress ·', '>Issued<']) expect(html).not.toContain(text);
  });

  it('an empty list offers the first challenge to a manager only', () => {
    expect(list(true, [])).toMatch(/No challenges yet[\s\S]*New challenge/);
    expect(list(false, [])).not.toContain('New challenge');
  });
});

describe('challenge form', () => {
  const html = renderToStaticMarkup(createElement(ChallengeEditor, {
    challenge: challenge({ rewardType: 'PERCENT_OFF', validTo: '2026-12-31T18:29:00.000Z' }), onClose: () => {}
  }));

  it('every field has a label', () => {
    const labelled = new Set([...html.matchAll(/<label[^>]*\bfor="([^"]+)"/g)].map((m) => m[1]));
    const fields = [...html.matchAll(/<(?:input|textarea)\b[^>]*>/g)].map((m) => m[0]).filter((tag) => !tag.includes('type="radio"') && !tag.includes('aria-hidden'));
    expect(fields.length).toBeGreaterThanOrEqual(10);
    for (const tag of fields) expect(labelled, tag).toContain(tag.match(/\bid="([^"]+)"/)?.[1]);
    for (const [tag] of html.matchAll(/<button\b[^>]*role="switch"[^>]*>/g)) expect(tag).toContain('aria-label=');
  });

  it('choices are real radio buttons, one picked in each named group', () => {
    const radios = [...html.matchAll(/<input\b[^>]*type="radio"[^>]*>/g)].map((m) => m[0]);
    for (const group of ['type', 'window', 'rewardType']) {
      expect(radios.filter((r) => r.includes(`name="${group}"`) && r.includes('checked'))).toHaveLength(1);
    }
    expect(html.match(/role="radiogroup" aria-label=/g)).toHaveLength(3);
  });

  it('has a place for errors that is read out, and shows dates in India time', () => {
    expect(html).toContain('role="alert"');
    expect(html).toContain('value="2026-12-31T23:59"');
  });
});
