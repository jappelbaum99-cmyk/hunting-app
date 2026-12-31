import { describe, expect, it } from 'vitest';

import { keepScentMarks, type CampMap } from '@/lib/campMap';
import { suggestStand } from '@/lib/standSuggest';

const at = (name: string, northM: number) => ({ name, lat: 38 + northM / 110_540, lng: -92 });
const stands = [at('Far', 900), at('Creek', 20), at('Ridge', 400), at('Way off', 9000)];
const here = (accuracyM: number) => ({ lat: 38, lng: -92, accuracyM });

describe('Suggesting a stand by GPS', () => {
  it("names the stand you're at, and lists the closest", () => {
    const s = suggestStand(stands, here(8));
    expect(s.at?.stand.name).toBe('Creek');
    expect(s.unsure).toBe(false);
    expect(s.nearby.map((n) => n.stand.name)).toEqual(['Creek', 'Ridge', 'Far']);
  });

  it("doesn't pick one when you're not at any", () => {
    const s = suggestStand(stands.slice(2), here(10));
    expect(s.at).toBeNull();
    expect(s.nearby.map((n) => n.stand.name)).toEqual(['Ridge']);
  });

  it('asks to check when two stands are within the GPS error', () => {
    expect(suggestStand([...stands, at('Creek 2', 35)], here(30)).unsure).toBe(true);
  });

  it('handles no stands', () => {
    expect(suggestStand([], here(10))).toEqual({ at: null, unsure: false, nearby: [] });
  });
});

describe('Bedding marks on the phone map', () => {
  const map = (scent?: boolean): CampMap => ({ properties: [], sections: [], trails: [], pins: [], areas: [{ id: 'a', name: 'Thicket', color: '#fff', geometry: { type: 'Polygon', coordinates: [] }, scent }] });
  it('keeps them when an older hub sends the map without', () => {
    expect(keepScentMarks(map(), map(true)).areas[0].scent).toBe(true);
    expect(keepScentMarks(map(false), map(true)).areas[0].scent).toBe(false);
    expect(keepScentMarks(map(), null).areas[0].scent).toBeUndefined();
  });
});
