// What's on the Action Board for each stand: notes, ideas and work put on it by
// hand, and its yearly maintenance as that comes due. A stand with something to
// do gets a flag, on the hub and on the phones.
import type { ActionItem, BoardStatus, CardSchedule, NoteKind } from '@/types/models';

// A hub card, or a card as the phones see it.
interface CardLike {
  kind: NoteKind;
  status: BoardStatus;
  standId?: string | null;
  schedule?: CardSchedule | null;
  deletedAt?: string | null;
}

// The stand a card is for, if any.
export function cardStandId(card: Pick<CardLike, 'standId' | 'schedule'>): string | null {
  if (card.standId) return card.standId;
  return card.schedule?.placeKind === 'marker' ? card.schedule.placeId : null;
}

// Something to do, not just an idea. "Work to do" sent from a phone lands under
// Ideas until someone moves it, but it still needs doing.
export const isTodo = (card: Pick<CardLike, 'kind' | 'status'>) => card.status === 'planned' || (card.status === 'idea' && card.kind === 'work');

// A stand's open cards, things to do first.
export function openCardsFor<C extends CardLike>(cards: C[], standId: string): C[] {
  return cards.filter((c) => !c.deletedAt && c.status !== 'done' && cardStandId(c) === standId).sort((a, b) => Number(isTodo(b)) - Number(isTodo(a)));
}

// How many things there are to do at each stand; stands with none are left out.
export function todoCounts(cards: CardLike[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const c of cards) {
    const standId = cardStandId(c);
    if (standId && !c.deletedAt && isTodo(c)) counts.set(standId, (counts.get(standId) ?? 0) + 1);
  }
  return counts;
}

// A card added on the hub for one stand.
export const standCardFields = (todo: boolean): Pick<ActionItem, 'kind' | 'status'> => (todo ? { kind: 'work', status: 'planned' } : { kind: 'thought', status: 'idea' });
