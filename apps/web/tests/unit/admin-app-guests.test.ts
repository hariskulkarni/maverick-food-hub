/** Guests, help and support of the staff app: the copies of the website's rules must stay equal to them. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { KIT_COPY } from '@/app/admin/reviews/kit/kit-client';
import { BUG_AREA_LABEL, BUG_STATUS_LABEL } from '@/lib/bug-report';
import { DELETION_TICKET_SUBJECT } from '@/lib/rider-consent';
import { ROLE_LABEL } from '@/server/permissions';
import { bookingActions } from '../../../admin-native/lib/guests';
import { KIT_COPY as APP_KIT_COPY, posterPage } from '../../../admin-native/lib/guests-poster';
import { firstStep, lessonBlocks, splitHighlight } from '../../../admin-native/lib/help';
import { chatItems, label, whatsapp } from '../../../admin-native/lib/support';
import * as tickets from '../../../admin-native/lib/support-tickets';

const web = (f: string) => readFileSync(resolve(__dirname, '../../src/lib', f), 'utf8');
const app = (f: string) => readFileSync(resolve(__dirname, '../../../admin-native/lib', f), 'utf8');

describe('copies of the website', () => {
  it.each([
    ['guests-reply-safety.ts', 'review-reply-safety.ts'], ['guests-templates.ts', 'review-templates.ts'],
    ['help-training-markdown.ts', 'training-markdown.ts'], ['help-training-video.ts', 'training-video.ts'],
  ])('%s is %s', (mine, theirs) => expect(app(mine)).toBe(web(theirs)));

  it('labels and texts', () => {
    expect(APP_KIT_COPY).toEqual(KIT_COPY);
    expect(tickets.BUG_STATUS_LABEL).toEqual(BUG_STATUS_LABEL);
    expect(tickets.BUG_AREA_LABEL).toEqual(BUG_AREA_LABEL);
    expect(tickets.ROLE_LABEL).toEqual(ROLE_LABEL);
    expect(tickets.DELETION_SUBJECT).toBe(DELETION_TICKET_SUBJECT);
  });
});

describe('guests', () => {
  it('offers only the steps a booking can take', () => {
    expect(bookingActions({ status: 'PENDING', depositPaid: false, depositAmount: 100 })).toEqual(['confirm', 'seat', 'deposit', 'noshow', 'cancel']);
    expect(bookingActions({ status: 'SEATED', depositPaid: true, depositAmount: 100 })).toEqual(['complete', 'cancel']);
    expect(bookingActions({ status: 'COMPLETED', depositPaid: false, depositAmount: 100 })).toEqual([]);
  });
  it('a printed card cannot be broken by a name', () => {
    const { html } = posterPage({ name: '<b>x</b> & "Sons"', title: 'T', body: 'B', footer: 'F', png: 'data:image/png;base64,AA', url: 'https://example.test/?a=1&b="2"' }, 'tent');
    expect(html).not.toContain('<b>x');
    expect(html).toContain('&#60;b&#62;x');
    expect(html).not.toContain('b="2"');
  });
});

describe('conversations and tickets', () => {
  it('newest first, one line for each day in India', () => {
    const m = (id: string, at: string) => ({ id, mine: false, author: null, body: id, at });
    expect(chatItems([m('a', '2027-01-01T18:00:00Z'), m('b', '2027-01-01T18:40:00Z'), m('c', '2027-01-01T19:00:00Z')]).map((x) => x.id)).toEqual(['c', 'b', 'day-2027-01-02', 'a', 'day-2027-01-01']);
  });
  it('addresses and labels', () => {
    expect(whatsapp('00000 00000')).toBe('https://wa.me/910000000000');
    expect(whatsapp('+91 00000 00000')).toBe('https://wa.me/910000000000');
    expect([label('PAYMENT_ISSUE'), label('KYC')]).toEqual(['Payment issue', 'KYC']);
  });
  it('filters tickets like the website', () => {
    const t = (o: Partial<tickets.Ticket>): tickets.Ticket => ({ id: 'x', orderId: null, orderCode: null, type: 'OTHER', status: 'OPEN', priority: 'NORMAL', message: 'Late', assignedTo: null, resolution: null, createdAt: '', ...o });
    const all = [t({ id: '1', orderCode: 'ORD-7' }), t({ id: '2', status: 'CLOSED', priority: 'HIGH' })];
    const f = { status: 'ALL', priority: 'ALL', type: 'ALL', text: '' };
    expect(tickets.filterTickets(all, { ...f, text: 'ord-7' }).map((x) => x.id)).toEqual(['1']);
    expect(tickets.filterTickets(all, { ...f, status: 'CLOSED', priority: 'HIGH' }).map((x) => x.id)).toEqual(['2']);
    expect(tickets.filterTickets(all, { ...f, type: 'RIDER_ISSUE' })).toEqual([]);
  });
});

describe('help and training', () => {
  it('draws a lesson from its stored text', () => {
    expect(lessonBlocks('## Start\n\nUse **gloves**.\n\n1. Wash\n2. Dry').map((b) => b.type)).toEqual(['h2', 'p', 'ol']);
    expect(splitHighlight('Close ⟦the⟧ till')).toEqual([{ v: 'Close ', hit: false }, { v: 'the', hit: true }, { v: ' till', hit: false }]);
  });
  it('opens at the first lesson left, then the quiz', () => {
    const at = (completedLessonIds: string[], state: string) => firstStep({ lessons: [{ id: 'a' }, { id: 'b' }], completedLessonIds, quiz: {}, status: { state } } as never);
    expect([at(['a'], 'IN_PROGRESS'), at(['a', 'b'], 'QUIZ_READY'), at(['a', 'b'], 'CERTIFIED')]).toEqual([1, 2, 0]);
  });
});
