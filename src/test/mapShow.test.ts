import { describe, expect, it } from 'vitest';

import { labelHidden, lineHidden, pinsHidden, quickOn, QUICK_TOGGLES, showOne, toggleQuick } from '@/field/mapShow';

const all = QUICK_TOGGLES[0].groups;

describe('Quick switches on the phone map', () => {
  it('hides everything but property lines, and brings it back as it was', () => {
    const mine = { hiddenPins: ['rub'], lineKinds: { trail: false } };
    const off = { ...mine, ...toggleQuick(mine, all) };
    expect(pinsHidden(off)).toBe(true);
    expect([lineHidden(off, 'area'), lineHidden(off, 'section'), lineHidden(off, 'trail'), lineHidden(off, 'property')]).toEqual([true, true, true, false]);
    expect(labelHidden(off, 'properties')).toBe(false);
    expect({ ...off, ...toggleQuick(off, all) }).toEqual({ ...mine, groupsOff: [] });
  });

  it('counts as on until all of its groups are off', () => {
    const pinsOff = toggleQuick({}, ['pins']);
    expect(quickOn(pinsOff, all)).toBe(true);
    expect(quickOn({ ...pinsOff, ...toggleQuick(pinsOff, all) }, all)).toBe(false);
  });

  it('shows just the one pin type turned on in a hidden group', () => {
    const view = { groupsOff: all };
    const next = showOne(view, { pin: 'stand' }, ['stand', 'rub', 'camera']);
    expect(next.hiddenPins).toEqual(['rub', 'camera']);
    expect(next.groupsOff).toEqual(['land', 'trails']);
  });

  it('shows just the one shape or name turned on in a hidden group', () => {
    const shape = showOne({ groupsOff: ['land'] }, { line: 'area' }, []);
    expect(shape.lineKinds).toEqual({ section: false, area: true });
    expect(shape.groupsOff).toEqual([]);
    const name = showOne({ groupsOff: ['names'] }, { label: 'stands' }, []);
    expect(name.labelKinds).toMatchObject({ stands: true, properties: false, pins: false });
  });
});
