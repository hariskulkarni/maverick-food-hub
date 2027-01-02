/** Suggestions while typing, landmarks, sharing the pin and warnings about it, by using the components' own handlers. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { hooks, mount } from '../helpers/mini-render';

vi.mock('react', async (load) => ({ ...(await load<object>()), ...hooks }));
vi.mock('leaflet', () => ({ default: {} }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/server/rider-auth', () => ({ auth: async () => null }));

import { decodePlusCode } from '@/lib/geo/plus-code';
import { accuracyNote, areaNote, encodePlusCode } from '@/lib/geo/pin';
import { haversineKm } from '@/lib/utils';

const json = (body: unknown, ok = true) => ({ ok, json: async () => body });
const place = (label: string, lat = 16.3, lng = 80.44) => ({ label, lat, lng });
const fetchMock = vi.fn();
const calls = (path: string) => fetchMock.mock.calls.filter(([url]) => String(url).startsWith(path));
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('SearchBox suggestions', () => {
  async function box(props: object = {}) {
    // Loaded anew each time: "off" lasts for the life of the page.
    const { SearchBox } = await import('@/components/map/search-box');
    const onPick = vi.fn();
    const ui = mount(SearchBox, { onPick, ...props });
    const input = () => ui.one((p) => p.role === 'combobox');
    const key = (k: string) => input().onKeyDown({ key: k, preventDefault() {}, stopPropagation() {}, nativeEvent: {} });
    const paste = (text: string) =>
      input().onPaste({ preventDefault() {}, currentTarget: { selectionStart: 0, selectionEnd: 0 }, clipboardData: { getData: () => text } });
    return { ui, onPick, input, key, paste, type: (value: string) => input().onChange({ target: { value } }), options: () => ui.all((p) => p.role === 'option') };
  }

  it('asks once after a pause, from three letters, with a rough position', async () => {
    fetchMock.mockResolvedValue(json({ enabled: true, places: [place('Brodipet'), place('Brodie Road')] }));
    const b = await box({ near: () => ({ lat: 16.306712, lng: 80.436512 }) });
    b.type('br');
    await settle(1000);
    expect(fetchMock).not.toHaveBeenCalled();
    b.type('bro');
    await settle(200);
    b.type('brod');
    await settle(300);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/geo/suggest?q=brod&lat=16.31&lng=80.44']);
    expect(b.options()).toHaveLength(2);
    expect(b.ui.text()).toContain('2 suggestions.');
    expect(b.onPick).not.toHaveBeenCalled();
    b.key('ArrowDown');
    expect(b.input()['aria-activedescendant']).toMatch(/-0$/);
    b.key('Enter');
    expect(b.onPick).toHaveBeenCalledWith(place('Brodipet'));
    expect(b.options()).toHaveLength(0);
  });

  it('never picks a lone suggestion by itself, and closes when the box loses focus', async () => {
    fetchMock.mockResolvedValue(json({ enabled: true, places: [place('Brodipet')] }));
    const b = await box();
    b.type('brod');
    await settle(300);
    expect(b.options()).toHaveLength(1);
    expect(b.onPick).not.toHaveBeenCalled();
    b.input().onBlur();
    expect(b.options()).toHaveLength(0);
  });

  it('stops asking once the server says it is off; Enter still searches', async () => {
    fetchMock.mockResolvedValueOnce(json({ enabled: false, places: [] }));
    const b = await box();
    b.type('brod');
    await settle(300);
    b.type('brodipet');
    await settle(1000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce(json({ status: 'found', places: [place('Brodipet')], approximate: false, message: null }));
    b.key('Enter');
    await settle();
    expect(calls('/api/geo/resolve')).toHaveLength(1);
    expect(b.onPick).toHaveBeenCalledWith(place('Brodipet'));
  });

  it('a screen that only looks goes to the first result and keeps the list; other screens wait for a choice', async () => {
    const two = { status: 'found', places: [place('Brodipet'), place('Brodie Road')], approximate: false, message: null };
    for (const showFirst of [true, false]) {
      fetchMock.mockResolvedValue(json(two));
      const b = await box({ showFirst });
      b.paste('brodi');
      await settle();
      expect(b.onPick.mock.calls).toEqual(showFirst ? [[place('Brodipet')]] : []);
      expect(b.options()).toHaveLength(2);
    }
  });

  it('lists the places the screen knows first, also when the map service knows nothing', async () => {
    const known = [place('Hotel Asha — Guntur'), place('Wok House — Guntur')];
    fetchMock.mockResolvedValue(json({ enabled: false, places: [] }));
    const b = await box({ known });
    b.type('hotel as');
    expect(b.options().map((o) => b.ui.textOf(o.props))).toEqual(['Hotel Asha — Guntur']);
    b.type('guntur');
    expect(b.options()).toHaveLength(0);
    b.type('hotel asha guntur');
    fetchMock.mockResolvedValue(json({ status: 'not_found', places: [], approximate: false, message: 'Nothing there' }));
    b.key('Enter');
    await settle();
    expect(b.onPick).toHaveBeenCalledWith(known[0]);
    expect(b.ui.text()).not.toContain('Nothing there');
  });

  it('only the live map shows a first guess', () => {
    const files = (fs.readdirSync('src', { recursive: true }) as string[]).filter((x) => {
      if (!x.endsWith('.tsx') || x === 'components/map/search-box.tsx') return false;
      const text = fs.readFileSync(`src/${x}`, 'utf8');
      return text.includes('<SearchBox') && /\bshowFirst\b/.test(text);
    });
    expect(files).toEqual(['components/live-rider-fleet-map.tsx']);
  });

  it('ignores a late answer to older text', async () => {
    let late!: (v: unknown) => void;
    fetchMock.mockReturnValueOnce(new Promise((r) => { late = r; }));
    fetchMock.mockResolvedValueOnce(json({ enabled: true, places: [place('Arundelpet')] }));
    const b = await box();
    b.type('brod');
    await settle(300);
    b.type('arun');
    await settle(300);
    late(json({ enabled: true, places: [place('Brodipet')] }));
    await settle();
    expect(fetchMock.mock.calls[0]![1].signal.aborted).toBe(true);
    expect(b.options().map((o) => b.ui.textOf(o.props))).toEqual(['Arundelpet']);
  });

  it('a paste searches at once and asks for no suggestions', async () => {
    fetchMock.mockResolvedValue(json({ status: 'found', places: [place('Brodipet')], approximate: false, message: null }));
    const b = await box();
    b.type('brod');
    b.paste('4th Line\nBrodipet');
    await settle(1000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(calls('/api/geo/resolve')[0]![1].body).toContain('4th Line, Brodipet');
    expect(b.onPick).toHaveBeenCalledTimes(1);
  });
});

describe('AddressPicker', () => {
  const saved = { label: 'Home', line1: '1 Road', line2: '', city: 'Guntur', state: 'AP', postalCode: '522002', country: 'IN', latitude: 16.3, longitude: 80.44 };
  const HERE = { latitude: 16.3, longitude: 80.44, accuracy: 20 };

  async function picker(props: object, reverse: object = { line1: 'Main Road', city: 'Guntur', state: 'AP', postalCode: '522002', country: 'IN' }) {
    fetchMock.mockImplementation(async (url: string) =>
      url.startsWith('/api/geo/nearby') ? json({ places: [place('Shankar Vilas, Brodipet, Guntur')] }) : json(reverse));
    const { AddressPicker } = await import('@/components/address-picker');
    const { SearchBox } = await import('@/components/map/search-box');
    const onChange = vi.fn();
    const ui = mount(AddressPicker, { onChange, ...props });
    await settle();
    const search = () => ui.one((_, type) => type === SearchBox);
    const locate = async (coords: object) => {
      vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: (ok: (p: object) => void) => ok({ coords }) } });
      search().onUseMyLocation();
      await settle();
      ui.text();
    };
    return { ui, search, locate, value: () => { ui.text(); return onChange.mock.lastCall![0]; } };
  }

  it('gives old callers the same value as before and never asks for landmarks', async () => {
    const p = await picker({ initial: saved });
    expect(p.value()).toStrictEqual(saved);
    await p.locate({ ...HERE, latitude: 16.31 });
    expect(p.value()).toStrictEqual({ ...saved, line1: 'Main Road', latitude: 16.31 });
    expect(calls('/api/geo/nearby')).toHaveLength(0);
    expect(p.ui.text()).not.toContain('Landmark');
  });

  it('passes a tapped landmark through, and drops it when the pin goes far away', async () => {
    const p = await picker({ initial: saved, landmark: true });
    expect(p.value().landmark).toBe('');
    // The exact pin goes in the body, never in the address.
    expect(calls('/api/geo/nearby')).toEqual([['/api/geo/nearby', expect.objectContaining({ method: 'POST', body: '{"lat":16.3,"lng":80.44}' })]]);
    p.ui.one((x) => x['aria-pressed'] === false).onClick();
    expect(p.value().landmark).toBe('Shankar Vilas');
    await p.locate({ ...HERE, latitude: 16.301 });
    expect(p.value().landmark).toBe('Shankar Vilas');
    await p.locate({ ...HERE, latitude: 16.4 });
    expect(p.value().landmark).toBe('');
  });

  it('keeps a typed landmark when the pin moves', async () => {
    const p = await picker({ initial: { ...saved, landmark: 'Old temple' }, landmark: true });
    await p.locate({ ...HERE, latitude: 16.4 });
    expect(p.value().landmark).toBe('Old temple');
  });

  it('searches from `near` until there is a pin', async () => {
    const near = { lat: 12.9, lng: 77.6 };
    const p = await picker({ near });
    expect(p.search().near()).toEqual(near);
    expect(p.value().latitude).toBeNull();
    await p.locate(HERE);
    expect(p.search().near()).toEqual({ lat: 16.3, lng: 80.44 });
  });

  it('warns about a rough location and about a pin far from the typed PIN code, and still gives the value', async () => {
    const p = await picker({ initial: saved }, { line1: 'MG Road', city: 'Vijayawada', state: 'AP', postalCode: '520001', country: 'IN' });
    await p.locate({ ...HERE, accuracy: 118 });
    expect(p.ui.text()).toContain('accurate to about 120 m');
    expect(p.ui.text()).toContain('in Vijayawada 520001, but you typed Guntur 522002');
    expect(p.value()).toMatchObject({ latitude: 16.3, postalCode: '520001' });
  });
});

describe('landmark of a saved address', () => {
  const row = {
    id: 'a1', label: 'Home', line1: '1 Road', line2: null, city: 'Guntur', state: null, postalCode: '522002', country: 'IN', latitude: 16.3, longitude: 80.44,
    isDefault: true, landmark: 'Old temple', floor: '2', instructions: null, labelType: 'HOME', labelName: null,
  };
  /** Opens the address, uses the real picker inside the dialog, saves, and gives back what was sent. */
  async function save(change: (picker: ReturnType<typeof mount>) => void, landmark: string | null = row.landmark) {
    fetchMock.mockImplementation(async (url: string) => json(url === '/api/geo/nearby' ? { places: [place('Shankar Vilas, Brodipet')] } : {}));
    const { AddressesClient } = await import('@/app/(customer)/profile/addresses/addresses-client');
    const { AddressPicker } = await import('@/components/address-picker');
    const page = mount(AddressesClient, { addresses: [{ ...row, landmark }], editId: 'a1' });
    const picker = mount(AddressPicker, page.one((p) => p.landmark === true));
    await settle();
    change(picker);
    picker.text();
    page.all((p) => !!p.onClick).find((e) => /^(Save|Update)/.test(page.textOf(e.props).trim()))!.props.onClick();
    await settle();
    const [, init] = calls('/api/customer/addresses/a1')[0]!;
    expect(init.method).toBe('PATCH');
    return JSON.parse(init.body);
  }
  const type = (value: string) => (picker: ReturnType<typeof mount>) =>
    picker.one((p) => String(p.id).endsWith('-landmark')).onChange({ target: { value } });

  it('is kept when nothing changes', async () => expect(await save(() => {})).toMatchObject({ landmark: 'Old temple', floor: '2' }));
  it('stays empty when there was none', async () => expect((await save(() => {}, null)).landmark).toBe(''));
  it('changes when typed', async () => expect((await save(type(' Bus stand '))).landmark).toBe('Bus stand'));
  it('changes when a nearby place is tapped', async () =>
    expect((await save((p) => p.one((x) => x['aria-pressed'] === false).onClick())).landmark).toBe('Shankar Vilas'));
  // An empty text, not a missing one: the API clears on "" and leaves the old landmark when the field is absent.
  it('is cleared when emptied', async () => expect((await save(type(''))).landmark).toBe(''));
});

describe('/api/geo/nearby', () => {
  const ask = async (body: unknown) => {
    const { POST } = await import('@/app/api/geo/nearby/route');
    return POST(new Request('http://localhost/api/geo/nearby', { method: 'POST', body: JSON.stringify(body) }));
  };
  afterEach(() => vi.unstubAllEnvs());

  it('takes the pin from the body, only', async () => {
    vi.stubEnv('PHOTON_URL', 'http://127.0.0.1:2322');
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ features: [{ geometry: { coordinates: [80.44, 16.3] }, properties: { name: 'Shankar Vilas' } }] })));
    expect(await (await ask({ lat: 16.3, lng: 80.44 })).json()).toEqual({ places: [place('Shankar Vilas')] });
    expect((await ask({ lat: 51.5, lng: 0 })).status).toBe(400);
    expect((await ask(null)).status).toBe(400);
    expect(await import('@/app/api/geo/nearby/route')).not.toHaveProperty('GET');
  });
  it('is empty without a search server of our own', async () => {
    vi.stubEnv('PHOTON_URL', '');
    expect(await (await ask({ lat: 16.3, lng: 80.44 })).json()).toEqual({ places: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('PinTools', () => {
  async function tools(navigator: object) {
    vi.stubGlobal('navigator', navigator);
    const { PinTools } = await import('@/components/address-picker');
    const ui = mount(PinTools, { pin: { lat: 16.3, lng: 80.44 } });
    return { ui, tap: async (label: string) => { ui.all((p) => !!p.onClick).find((e) => ui.textOf(e.props).includes(label))!.props.onClick(); await settle(); } };
  }
  const link = 'https://www.google.com/maps/search/?api=1&query=16.3,80.44';

  it('copies the code and the location, and shows the text when copying is refused', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const t = await tools({ clipboard: { writeText } });
    await t.tap('+');
    await t.tap('Copy location');
    expect(writeText.mock.calls.flat()).toEqual([encodePlusCode({ lat: 16.3, lng: 80.44 }), '16.300000, 80.440000']);
    writeText.mockRejectedValue(new Error('no'));
    await t.tap('Copy location');
    expect(t.ui.text()).toContain('Copy this yourself: 16.300000, 80.440000');
  });

  it('shares, copies the link where sharing is missing, and does nothing when the person cancels', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const share = vi.fn().mockRejectedValue(Object.assign(new Error(), { name: 'AbortError' }));
    await (await tools({ clipboard: { writeText }, share })).tap('Share');
    expect(share.mock.calls[0]![0].url).toBe(link);
    expect(writeText).not.toHaveBeenCalled();
    await (await tools({ clipboard: { writeText } })).tap('Share');
    expect(writeText).toHaveBeenCalledWith(link);
  });
});

describe('pin helpers', () => {
  it('encodes plus codes', () => {
    // From the Open Location Code project's own test data.
    expect(encodePlusCode({ lat: 20.3700625, lng: 2.7821875 })).toBe('7FG49QCJ+2V');
    expect(encodePlusCode({ lat: 47.0000625, lng: 8.0000625 })).toBe('8FVC2222+22');
    const at = { lat: 16.306712, lng: 80.436512 };
    expect(haversineKm(decodePlusCode(encodePlusCode(at)), at)).toBeLessThan(0.011);
  });
  it('warns only when accuracy is worse than 50 m', () => {
    expect(accuracyNote(50)).toBeNull();
    expect(accuracyNote(2300)).toContain('2.3 km');
  });
  it('compares PIN codes by district, towns only without them, and is quiet when unsure', () => {
    const a = (postalCode: string, city: string) => ({ postalCode, city });
    expect(areaNote(a('522007', 'Brodipet'), a('522 002', 'Guntur'))).toBeNull();
    expect(areaNote(a('520001', ''), a('522002', ''))).toContain('520001');
    expect(areaNote(a('', 'Vijayawada'), a('522002', 'Guntur'))).toContain('Vijayawada');
    expect(areaNote(a('', 'Guntur East'), a('5220', 'guntur'))).toBeNull();
    expect(areaNote(a('', ''), a('522002', 'Guntur'))).toBeNull();
  });
});
