// The Action Board: notes from phones become cards on the hub, and plot work
// from a phone goes straight into that food plot's log. Phones see a packed copy
// of the board and check cards off with notes too.
import { PLOT_ACTIONS, saveEntry } from '@/lib/plotLog';
import { cardStandId } from '@/lib/standCards';
import type { ActionItem, BoardStatus, FieldNote, MapArea, NoteKind } from '@/types/models';

export const NOTE_KINDS: Record<NoteKind, string> = {
  stand: 'Stand idea',
  work: 'Work to do',
  thought: 'Thought',
};

// 'planned' is stored as is; people see it as To do.
export const BOARD_STATUSES: Record<BoardStatus, string> = {
  idea: 'Idea',
  planned: 'To do',
  done: 'Done',
};

// The open lists, in the order they're shown. Done sits in a dropdown below them.
export const BOARD_LISTS: { status: BoardStatus; heading: string }[] = [
  { status: 'planned', heading: 'To do' },
  { status: 'idea', heading: 'Ideas' },
];

// Sent to phones through the camp document, which has a size limit, so finished
// cards stop being sent after this many.
const DONE_CARDS_SHARED = 30;
// The camp document holds the phones' map too (up to 800,000 characters) and
// can't pass about a million, so the board stays well under the rest.
export const MAX_CAMP_BOARD_CHARS = 60_000;
// Long cards are cut short on the phones.
const CARD_TEXT_CHARS = 600;

// What phones see of a card. `due` is set on cards made by a schedule.
export type BoardCard = Pick<ActionItem, 'id' | 'kind' | 'text' | 'status' | 'lat' | 'lng' | 'loggedBy' | 'createdAt'> & {
  due?: { label: string; end: string } | null;
  // The stand it's about. Left out when there isn't one, to keep the board small.
  standId?: string | null;
};

// Scheduled work and dated plans still ahead, as phones see them.
export interface CampComing {
  title: string;
  place: string;
  when: string;
}

// The Action Board as the camp's phones see it: read from the camp document,
// packed as one piece of text (src/lib/camp.ts publishBoard).
export interface CampBoard {
  cards: BoardCard[];
  coming: CampComing[];
}

// What phones see of a food plot.
export interface CampPlot {
  id: string;
  name: string;
  planted: string | null;
}

// Packs the board for the phones, dropping finished cards, then coming-up
// work, then the oldest ideas if it would be too big for the camp document.
export function packCampBoard(items: ActionItem[], coming: CampComing[]): string {
  const cards = boardCards(items).map((c) => (c.text.length > CARD_TEXT_CHARS ? { ...c, text: `${c.text.slice(0, CARD_TEXT_CHARS - 1)}…` } : c));
  const board: CampBoard = { cards, coming: coming.slice(0, 40) };
  let text = JSON.stringify(board);
  while (text.length > MAX_CAMP_BOARD_CHARS && (board.cards.length || board.coming.length)) {
    const lastDone = board.cards.map((c) => c.status).lastIndexOf('done');
    if (lastDone >= 0) board.cards.splice(lastDone, 1);
    else if (board.coming.length) board.coming.pop();
    else board.cards.pop();
    text = JSON.stringify(board);
  }
  return text;
}

export function unpackCampBoard(text: string | null): CampBoard | null {
  if (!text) return null;
  try {
    const board = JSON.parse(text) as Partial<CampBoard>;
    return { cards: Array.isArray(board.cards) ? board.cards : [], coming: Array.isArray(board.coming) ? board.coming : [] };
  } catch {
    return null;
  }
}

// A phone's note that checks off a card. Its text says what was done, so a hub
// from before check-offs makes it a card that reads sensibly.
export function checkOffNote(card: Pick<BoardCard, 'id' | 'kind' | 'text'>, loggedBy: string | null, at = new Date().toISOString()): FieldNote {
  return { id: crypto.randomUUID(), createdAt: at, updatedAt: at, deletedAt: null, kind: card.kind, text: `Done: ${card.text}`, lat: null, lng: null, loggedBy, plot: null, done: card.id };
}

export function boardCards(items: ActionItem[]): BoardCard[] {
  const newestFirst = [...items].filter((i) => !i.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const done = newestFirst.filter((i) => i.status === 'done').slice(0, DONE_CARDS_SHARED);
  return [...newestFirst.filter((i) => i.status !== 'done'), ...done].map(({ id, kind, text, status, lat, lng, loggedBy, createdAt, schedule, standId }) => ({
    ...(cardStandId({ schedule, standId }) ? { standId: cardStandId({ schedule, standId }) } : {}),
    due: schedule ? { label: schedule.dueLabel, end: schedule.dueEnd } : null,
    id,
    kind,
    text,
    status,
    lat,
    lng,
    loggedBy,
    createdAt,
  }));
}

// Sorts incoming notes into new cards and food plots with new log entries.
// Both are skipped once the hub has them, so a card's edits and a removed log
// entry stay as the hub left them. The one exception: a note changed on the
// phone after the hub took it in (the phone hadn't heard yet) updates its card,
// if that change is newer than anything done to the card here and the card
// wasn't removed. Plot work for a plot this hub doesn't have becomes a card, so it isn't lost.
// A check-off note (`done`) moves its card to Done, in `checked`, when it's
// newer than anything done to the card here: so it's taken in once, and a card
// taken back out of Done on a hub stays out.
export function placeNotes(
  notes: FieldNote[],
  items: ActionItem[],
  areas: MapArea[],
  propertyAt: (lng: number, lat: number) => string | null,
): { items: ActionItem[]; areas: MapArea[]; updated: ActionItem[]; checked: { card: ActionItem; note: FieldNote }[] } {
  const known = new Map(items.map((i) => [i.id, i]));
  const changed = new Map<string, MapArea>();
  const fresh: ActionItem[] = [];
  const updated: ActionItem[] = [];
  const checked: { card: ActionItem; note: FieldNote }[] = [];
  for (const note of notes) {
    if (note.done) {
      const card = known.get(note.done);
      if (card && !card.deletedAt && !note.deletedAt && card.status !== 'done' && note.updatedAt > card.updatedAt && !checked.some((c) => c.card.id === card.id)) {
        checked.push({ card: { ...card, status: 'done' }, note });
      }
      continue;
    }
    const card = known.get(note.id);
    if (card) {
      if (card.source === 'phone' && !card.deletedAt && !note.deletedAt && note.updatedAt > card.updatedAt) {
        updated.push({ ...card, kind: note.kind, text: cardText(note), updatedAt: note.updatedAt, ...(note.standId !== undefined ? { standId: note.standId } : {}) });
      }
      continue;
    }
    if (note.deletedAt) continue;
    const plot = note.plot;
    const area = plot ? (changed.get(plot.areaId) ?? areas.find((a) => a.id === plot.areaId)) : undefined;
    if (plot && area) {
      if (area.log?.some((e) => e.id === note.id)) continue;
      changed.set(
        area.id,
        saveEntry(area, {
          id: note.id,
          action: plot.action,
          what: plot.what,
          date: plot.date,
          notes: note.text || null,
          createdAt: note.createdAt,
          deletedAt: null,
          fromPhone: true,
          loggedBy: note.loggedBy,
        }),
      );
      continue;
    }
    fresh.push({
      id: note.id,
      createdAt: note.createdAt,
      updatedAt: note.updatedAt,
      deletedAt: null,
      kind: note.kind,
      text: cardText(note),
      status: 'idea',
      lat: note.lat,
      lng: note.lng,
      loggedBy: note.loggedBy,
      propertyId: note.lat !== null && note.lng !== null ? propertyAt(note.lng, note.lat) : null,
      source: 'phone',
      markerId: null,
      standId: note.standId ?? null,
    });
  }
  return { items: fresh, areas: [...changed.values()], updated, checked };
}

// A card's text: the note, after the plot work when it's for a plot this hub doesn't have.
function cardText(note: FieldNote): string {
  const plot = note.plot;
  const work = plot ? `${PLOT_ACTIONS[plot.action]}${plot.what ? ` ${plot.what}` : ''} (${plot.date})` : null;
  return [work, note.text].filter(Boolean).join(': ');
}
