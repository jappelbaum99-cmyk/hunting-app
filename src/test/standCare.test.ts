import { describe, expect, it } from 'vitest';

import { boardCards, placeNotes } from '@/lib/actionBoard';
import { dueCards, markDone, nextDue, schedulePlaces } from '@/lib/schedules';
import { openCardsFor, todoCounts } from '@/lib/standCards';
import { careSchedule, copyCare, suggestedCare } from '@/lib/standCare';
import { standDensity } from '@/lib/standDensity';
import type { ActionItem, FieldNote, MapMarker } from '@/types/models';

const at = '2027-01-05T12:00:00.000Z';
const base = { createdAt: at, updatedAt: at, deletedAt: null };
const stand = (id: string, extra: Partial<MapMarker> = {}): MapMarker => ({ ...base, id, propertyId: 'p', type: 'stand', name: `Stand ${id}`, lat: 38.05, lng: -92.65, notes: null, goodWinds: [], ...extra });
const card = (id: string, extra: Partial<ActionItem> = {}): ActionItem => ({ ...base, id, kind: 'work', text: id, status: 'planned', lat: null, lng: null, loggedBy: null, propertyId: null, source: 'hub', markerId: null, ...extra });
const note = (extra: Partial<FieldNote> = {}): FieldNote => ({ ...base, id: 'n', kind: 'work', text: 'Fix the seat', lat: 38, lng: -92, loggedBy: 'Sam', ...extra });
const straps = careSchedule({ detail: 'Check straps and pads', startMonth: 8, endMonth: 8 }, 'straps', at);

describe('yearly stand maintenance', () => {
  it('puts a card on the board ahead of August, for that stand', () => {
    const places = schedulePlaces({ areas: [], sections: [], markers: [stand('a', { schedules: [straps] }), stand('b')] });
    expect(places).toHaveLength(1);
    expect(dueCards(places, [], 60, '2027-01-05')).toHaveLength(0);
    const [due] = dueCards(places, [], 60, '2027-07-01');
    expect(due).toMatchObject({ id: 'schedule-straps-2027', text: 'Check straps and pads: Stand a', standId: 'a', status: 'planned' });
    expect(todoCounts([due]).get('a')).toBe(1);
  });

  it('comes back the next year once done, and two jobs done together both count', () => {
    const lanes = careSchedule({ detail: 'Trim shooting lanes', startMonth: 7, endMonth: 8 }, 'lanes', at);
    const both = markDone(markDone(stand('a', { schedules: [straps, lanes] }), 'straps', '2027-08-10', 2027), 'lanes', '2027-08-10', 2027);
    expect(both.schedules?.map((s) => nextDue(s, '2027-08-11').season)).toEqual([2028, 2028]);
  });

  it('suggests jobs by stand type and leaves out ones it has', () => {
    expect(suggestedCare('stand', undefined)[0].detail).toBe('Check straps and pads');
    expect(suggestedCare('stand', [straps]).some((j) => j.detail === 'Check straps and pads')).toBe(false);
    expect(suggestedCare('blind', undefined)[0].detail).not.toBe('Check straps and pads');
  });

  it('copies jobs to stands of the same type that lack them, fresh', () => {
    const from = stand('a', { schedules: [{ ...straps, lastDone: '2026-08-01', handledSeason: 2026 }] });
    const has = stand('b', { schedules: [{ ...straps, id: 'own' }] });
    const copies = copyCare(from, [from, has, stand('c'), stand('d', { type: 'blind' })], () => 'new', at);
    expect(copies.map((m) => m.id)).toEqual(['c']);
    expect(copies[0].schedules).toMatchObject([{ id: 'new', lastDone: null, handledSeason: null }]);
  });
});

describe('notes and cards for stands', () => {
  it('keeps the stand from a phone note to the board and back to the phones', () => {
    const [made] = placeNotes([note({ standId: 'a' })], [], [], () => null).items;
    expect(made.standId).toBe('a');
    expect(boardCards([made])[0].standId).toBe('a');
    expect('standId' in boardCards([card('x')])[0]).toBe(false);
  });

  it('changes or clears the stand when the note changes, but not for an older phone', () => {
    const have = card('n', { source: 'phone', standId: 'a' });
    const later = '2027-01-06T00:00:00.000Z';
    expect(placeNotes([note({ updatedAt: later, standId: null })], [have], [], () => null).updated[0].standId).toBeNull();
    expect(placeNotes([note({ updatedAt: later })], [have], [], () => null).updated[0].standId).toBe('a');
  });

  it('flags work, not plain ideas or finished cards', () => {
    const cards = [card('idea', { standId: 'a', kind: 'thought', status: 'idea' }), card('phone', { standId: 'a', status: 'idea' }), card('done', { standId: 'b', status: 'done' }), card('none')];
    expect([...todoCounts(cards)]).toEqual([['a', 1]]);
    expect(openCardsFor(cards, 'a').map((c) => c.id)).toEqual(['phone', 'idea']);
  });
});

describe('stand density', () => {
  it('counts stands inside each property', () => {
    const box = (w: number) => ({ type: 'Polygon' as const, coordinates: [[[w, 38], [w + 0.01, 38], [w + 0.01, 38.01], [w, 38.01], [w, 38]]] });
    const rows = standDensity(
      [{ lat: 38.005, lng: -92.005 }, { lat: 38.002, lng: -92.002 }, { lat: 40, lng: -92 }],
      [{ id: 'east', name: 'East', boundary: box(-92.01) }, { id: 'west', name: 'West', boundary: box(-93) }],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'east', stands: 2 });
    expect(rows[0].acresPerStand).toBeCloseTo(rows[0].acres / 2);
  });
});
