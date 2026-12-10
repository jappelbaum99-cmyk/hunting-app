import { describe, expect, it } from 'vitest';

import { checkOffNote, MAX_CAMP_BOARD_CHARS, packCampBoard, placeNotes, unpackCampBoard } from '@/lib/actionBoard';
import type { ActionItem, FieldNote } from '@/types/models';

const card = (id: string, extra: Partial<ActionItem> = {}): ActionItem => ({
  id,
  createdAt: '2026-11-01T12:00:00.000Z',
  updatedAt: '2026-11-01T12:00:00.000Z',
  deletedAt: null,
  kind: 'work',
  text: `Card ${id}`,
  status: 'planned',
  lat: null,
  lng: null,
  loggedBy: null,
  propertyId: null,
  source: 'hub',
  markerId: null,
  ...extra,
});

describe('Action Board for the phones', () => {
  it('packs open cards and coming-up work, and unpacks them', () => {
    const text = packCampBoard([card('a'), card('b', { status: 'done' }), card('c', { deletedAt: '2026-11-02' })], [{ title: 'Burn', place: 'North', when: 'Feb–Mar 2027' }]);
    const board = unpackCampBoard(text);
    expect(board?.cards.map((c) => c.id)).toEqual(['a', 'b']);
    expect(board?.coming).toHaveLength(1);
    expect(unpackCampBoard('not json')).toBeNull();
    expect(unpackCampBoard(null)).toBeNull();
  });

  it('stays under the size limit, dropping finished cards first', () => {
    const long = 'x'.repeat(590);
    const items = [...Array.from({ length: 150 }, (_, i) => card(`open${i}`, { text: long })), card('done', { status: 'done' })];
    const text = packCampBoard(items, []);
    expect(text.length).toBeLessThanOrEqual(MAX_CAMP_BOARD_CHARS);
    expect(unpackCampBoard(text)?.cards.some((c) => c.id === 'done')).toBe(false);
  });

  it('a check-off from a phone moves its card to Done once', () => {
    const items = [card('a')];
    const note: FieldNote = checkOffNote(items[0], 'Sam', '2026-11-05T12:00:00.000Z');
    const placed = placeNotes([note], items, [], () => null);
    expect(placed.items).toHaveLength(0);
    expect(placed.checked.map((c) => [c.card.id, c.card.status])).toEqual([['a', 'done']]);
    // Taken back out of Done on the hub later: the old check-off doesn't move it again.
    const reopened = [card('a', { updatedAt: '2026-11-06T12:00:00.000Z' })];
    expect(placeNotes([note], reopened, [], () => null).checked).toHaveLength(0);
    // Already done, or removed: nothing to do.
    expect(placeNotes([note], [card('a', { status: 'done' })], [], () => null).checked).toHaveLength(0);
    expect(placeNotes([note], [card('a', { deletedAt: '2026-11-02' })], [], () => null).checked).toHaveLength(0);
  });
});
