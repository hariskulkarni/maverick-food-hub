import { describe, it, expect, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PrepExtend, PrepMinutes } from '@/components/orders/prep-time';

const now = Date.parse('2026-12-28T13:55:00Z');
const order = { id: 'o1', code: 'FL-1', status: 'RECEIVED', suggestedPrepMin: 35, estimatedReadyAt: '2026-12-28T14:15:00Z' };
const choose = (o: object, value?: number) => renderToStaticMarkup(createElement(PrepMinutes, { order: { ...order, ...o }, value, onChange: vi.fn() }));
const extend = (o: object, at = now) => renderToStaticMarkup(createElement(PrepExtend, { order: { ...order, ...o }, now: at, onSaved: vi.fn() }));

describe('kitchen time controls', () => {
  it('the minutes are filled in before cooking, and gone after', () => {
    expect(choose({})).toMatch(/Food ready in.*<option value="35" selected="">35 min/);
    expect(choose({}, 20)).toContain('<option value="20" selected="">');
    expect(choose({ status: 'PREPARING' })).toBe('');
  });
  it('more time can be added only while cooking, and a late order says so in words', () => {
    expect(extend({})).toBe('');
    expect(extend({ status: 'READY' })).toBe('');
    expect(extend({ status: 'PREPARING' })).toMatch(/Ready by 7:45\spm.*Add 5 minutes to order FL-1.*Add 10 minutes to order FL-1/);
    expect(extend({ status: 'PREPARING' }, now + 21 * 60_000)).toMatch(/Was due 7:45\spm\. Need more time\?/);
  });
});
