/** Pasted text in, a place (or what to search for) out. Every sample is a public landmark or made up. */
import { describe, it, expect } from 'vitest';
import { cleanAddress, parseLocation } from '@/lib/geo/parse-location';
import { decodePlusCode, recoverPlusCode } from '@/lib/geo/plus-code';

const at = (lat: number, lng: number) => ({ kind: 'point', lat: expect.closeTo(lat, 4), lng: expect.closeTo(lng, 4) });
const exact = (lat: number, lng: number) => ({ ...at(lat, lng), approximate: false, swapped: false });
const pin = 'data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d12.9352!4d77.6245!16s%2Fg%2F1';

describe('parseLocation: coordinates', () => {
  it.each([
    ['12.9352, 77.6245'], ['12.9352,77.6245'], ['12.9352 77.6245'], ['(12.9352, 77.6245)'], ['  12.9352 ;  77.6245 \n'],
    ['12.9352° N, 77.6245° E'], ['Lat: 12.9352, Lng: 77.6245'], ['Latitude 12.9352 Longitude 77.6245'],
    ['I am at 12.9352, 77.6245 please come'], ['Location: 12.9352, 77.6245'],
    [`12°56'06.7"N 77°37'28.2"E`], ['12°56′06.7″N, 77°37′28.2″E'], [`N 12°56'06.7" E 77°37'28.2"`],
    [`12° 56.112' N 77° 37.470' E`], ['12 56 06.7 N, 77 37 28.2 E'], ['N12 56.112 E77 37.470'],
  ])('%s', (text) => {
    expect(parseLocation(text)).toMatchObject(exact(12.9352, 77.6245));
  });
  it('turns a swapped pair round and says so', () => {
    expect(parseLocation('77.6245, 12.9352')).toMatchObject({ ...at(12.9352, 77.6245), swapped: true });
  });
  it('keeps a real place outside India as it is', () => {
    expect(parseLocation('51.5007, -0.1246')).toMatchObject(exact(51.5007, -0.1246));
  });
  it.each(['95.1234, 190.1234', '12, 77', 'Shop 4.5, 12.30 Main Road', '12-3-45, Brodipet 2/14', '12°75\'06"N 77°37\'28"E', '9876543210'])('is not a place: %s', (text) => {
    expect(parseLocation(text).kind).not.toBe('point');
  });
});

describe('parseLocation: links', () => {
  it.each([
    // The pin wins over the middle of the map (@).
    ['place link', `https://www.google.com/maps/place/Cubbon+Park/@12.9999,77.9999,17z/${pin}`],
    ['link inside a chat', `Hi, come here https://www.google.com/maps/place/Cubbon+Park/@12.9,77.9,17z/${pin}. Call me!`],
    ['q', 'https://maps.google.com/?q=12.9352,77.6245'],
    ['encoded comma (WhatsApp)', 'https://maps.google.com/maps?q=12.9352%2C77.6245&z=17&hl=en'],
    ['http and co.in', 'http://www.google.co.in/maps?q=loc:12.9352,77.6245'],
    ['no scheme', 'www.google.com/maps?q=12.9352,77.6245'],
    ['search api', 'https://www.google.com/maps/search/?api=1&query=12.9352%2C77.6245'],
    ['search path', 'https://www.google.com/maps/search/12.9352,+77.6245?entry=tts'],
    ['dir api', 'https://www.google.com/maps/dir/?api=1&destination=12.9352,77.6245&travelmode=driving'],
    ['dir path', 'https://www.google.com/maps/dir/12.9,77.5/12.9352,77.6245/@12.91,77.55,14z'],
    ['dir data', 'https://www.google.com/maps/dir/A/B/@12.9,77.6,14z/data=!4m9!4m8!1m0!1m5!1m1!1s0x0:0x0!2m2!1d77.6245!2d12.9352!3e0'],
    ['ll', 'https://maps.google.com/?ll=12.9352,77.6245&z=16'],
    ['degrees in a place link', 'https://www.google.com/maps/place/12%C2%B056\'06.7%22N+77%C2%B037\'28.2%22E/@12.9,77.6,17z'],
    ['Apple ll', 'https://maps.apple.com/?ll=12.9352,77.6245&q=Dropped%20Pin'],
    ['Apple place', 'https://maps.apple.com/place?address=MG%20Road&coordinate=12.9352,77.6245&name=Marked'],
    ['Apple daddr', 'https://maps.apple.com/?daddr=12.9352,77.6245&dirflg=d'],
    ['OpenStreetMap', 'https://www.openstreetmap.org/?mlat=12.9352&mlon=77.6245#map=17/12.9/77.6'],
    ['Waze', 'https://waze.com/ul?ll=12.9352%2C77.6245&navigate=yes'],
    ['geo', 'geo:12.9352,77.6245?z=17'],
    ['geo with q', 'geo:0,0?q=12.9352,77.6245(Cubbon+Park)'],
    ['navigation', 'google.navigation:q=12.9352,77.6245&mode=l'],
  ])('%s', (_name, text) => {
    expect(parseLocation(text)).toMatchObject(exact(12.9352, 77.6245));
  });
  it('keeps the name of the place', () => {
    expect(parseLocation(`https://www.google.com/maps/place/Cubbon+Park/${pin}`)).toMatchObject({ label: 'Cubbon Park' });
    expect(parseLocation('geo:0,0?q=12.9352,77.6245(Cubbon+Park)')).toMatchObject({ label: 'Cubbon Park' });
  });
  it('marks a bare map centre as approximate', () => {
    expect(parseLocation('https://www.google.com/maps/@12.9352,77.6245,15z')).toMatchObject({ ...at(12.9352, 77.6245), approximate: true });
  });
  it('searches by name near the map centre when a link has no pin', () => {
    expect(parseLocation('https://www.google.com/maps/place/Cubbon+Park,+Bengaluru/@12.97,77.59,15z')).toEqual({
      kind: 'address', text: 'Cubbon Park, Bengaluru', near: { lat: 12.97, lng: 77.59 },
    });
    expect(parseLocation('https://maps.google.com/?q=Charminar,+Hyderabad&ftid=0x0:0x0')).toEqual({ kind: 'address', text: 'Charminar, Hyderabad' });
    expect(parseLocation('https://maps.apple.com/?address=Charminar,%20Hyderabad')).toEqual({ kind: 'address', text: 'Charminar, Hyderabad' });
    expect(parseLocation('geo:0,0?q=Charminar%2C%20Hyderabad')).toEqual({ kind: 'address', text: 'Charminar, Hyderabad' });
  });
  it.each([
    ['https://maps.app.goo.gl/AbCdEf123', 'https://maps.app.goo.gl/AbCdEf123'],
    ['Shop is here: http://goo.gl/maps/AbC1 ok?', 'https://goo.gl/maps/AbC1'],
    ['maps.app.goo.gl/AbCdEf123', 'https://maps.app.goo.gl/AbCdEf123'],
    ['https://maps.apple/p/AbC1', 'https://maps.apple/p/AbC1'],
  ])('needs expanding: %s', (text, url) => {
    expect(parseLocation(text)).toEqual({ kind: 'short_link', url });
  });
  it.each(['https://maps.google.com/?cid=123', 'https://example.com/menu', 'I am here https://example.com/x', 'https://goo.gl/abc', 'https://maps.app.goo.gl.example.com/x'])(
    'says a link cannot be read: %s', (text) => expect(parseLocation(text)).toEqual({ kind: 'unreadable_link' }),
  );
});

describe('plus codes', () => {
  it('decodes the published samples', () => {
    expect(decodePlusCode('8FVC2222+22')).toEqual({ lat: expect.closeTo(47.0000625, 7), lng: expect.closeTo(8.0000625, 7) });
    const p = decodePlusCode('9C3W9QCJ+2VX');
    expect(p.lat).toBeCloseTo(51.3701125, 6);
    expect(p.lng).toBeCloseTo(-1.217765625, 6);
  });
  it('recovers a short code near a town, across a cell edge too', () => {
    expect(recoverPlusCode('9QCJ+2VX', { lat: 51.3708675, lng: -1.217765625 }).lat).toBeCloseTo(51.3701125, 6);
    expect(recoverPlusCode('CJ+2VX', { lat: 51.3708675, lng: -1.217765625 }).lng).toBeCloseTo(-1.217765625, 6);
    const p = recoverPlusCode('22+22', { lat: 46.9999, lng: 7.9999 });
    expect([p.lat, p.lng]).toEqual([expect.closeTo(47.0000625, 6), expect.closeTo(8.0000625, 6)]);
  });
  it('reads them from pasted text', () => {
    const india = parseLocation('My place: 7J4VXHPF+3R');
    expect(india).toMatchObject({ kind: 'point', approximate: false });
    expect(parseLocation('https://plus.codes/7J4VXHPF+3R')).toEqual(india);
    expect(parseLocation('https://www.google.com/maps/place/7J4VXHPF%2B3R')).toEqual(india);
    expect(parseLocation('XHPF+3R Bengaluru, Karnataka')).toEqual({ kind: 'plus_code', code: 'XHPF+3R', town: 'Bengaluru, Karnataka' });
    expect(parseLocation('xhpf+3r')).toEqual({ kind: 'plus_code', code: 'XHPF+3R', town: '' });
  });
});

describe('address text', () => {
  it.each([
    ['Deliver to: 12 MG Road,\nBengaluru\n560 001', '12 MG Road, Bengaluru, 560001'],
    ['Name: Test Person\nPhone: +91 98765 43210\nAddress: Flat 4B, Rose Residency\nKoramangala, Bengaluru - 560034', 'Flat 4B, Rose Residency, Koramangala, Bengaluru - 560034'],
    ['Name: Test Person Mobile: 9876543210 Address: 12 MG Road, Bengaluru 560001', '12 MG Road, Bengaluru 560001'],
    ['12 MG Road, Bengaluru 560001, Ph 98765-43210', '12 MG Road, Bengaluru 560001'],
    ['Charminar, Hyderabad 500002 040 2345 6789 test@example.com', 'Charminar, Hyderabad 500002'],
    ['C/o Test Person, 80 Feet Road, Bengaluru', '80 Feet Road, Bengaluru'],
    ['Dr Rajkumar Road, Bengaluru', 'Dr Rajkumar Road, Bengaluru'],
    ['చార్మినార్, హైదరాబాద్', 'చార్మినార్, హైదరాబాద్'],
  ])('%s', (text, out) => {
    expect(parseLocation(text)).toEqual({ kind: 'address', text: out });
  });
  it('never lets a phone number through', () => {
    for (const n of ['9876543210', '+919876543210', '+91 98765 43210', '09876543210', '987 654 3210', '9876-543-210', '+1 415 555 2671'])
      expect(cleanAddress(`Brodipet, Guntur 522002 ${n}`)).toBe('Brodipet, Guntur 522002');
  });
  it('has nothing to search for in empty or personal-only text', () => {
    expect(parseLocation('  \n ')).toEqual({ kind: 'empty' });
    expect(parseLocation('Phone: 98765 43210')).toEqual({ kind: 'empty' });
  });
  it('stays fast on hostile input', () => {
    const t = Date.now();
    for (const s of ['1 '.repeat(1000), 'name '.repeat(400), '9'.repeat(2000), 'https://'.repeat(250), "1°1'".repeat(500), ' '.repeat(1999) + 'x', '!3d1'.repeat(500)]) parseLocation(s);
    expect(Date.now() - t).toBeLessThan(1000);
  });
});
