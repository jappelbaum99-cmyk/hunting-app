import { useState } from 'react';

import { Icon } from '@/components/Icon';
import type { FieldData, FieldStand } from '@/field/fieldData';
import { checkOffNote, NOTE_KINDS, type BoardCard } from '@/lib/actionBoard';
import { todayDate } from '@/lib/plotLog';
import { isOverdue } from '@/lib/schedules';
import { isTodo, openCardsFor, todoCounts } from '@/lib/standCards';
import type { FieldNote } from '@/types/models';

export const todoLabel = (n: number) => `${n} to do`;

// Notes for a stand still on this phone: the board doesn't have them yet.
const waitingNotes = (data: FieldData) => {
  const onBoard = new Set((data.campBoard?.cards ?? []).map((c) => c.id));
  return data.notes.filter((n) => n.standId && !n.done && !n.deletedAt && !onBoard.has(n.id));
};

// Board cards, without the ones just checked off on this phone.
const openBoard = (data: FieldData) => {
  const checking = new Set(data.notes.map((n) => n.done).filter(Boolean));
  return (data.campBoard?.cards ?? []).filter((c) => !checking.has(c.id));
};

const asCard = (n: FieldNote) => ({ kind: n.kind, status: 'idea' as const, standId: n.standId });

// How many things there are to do at each stand, as far as this phone knows.
export const phoneTodos = (data: FieldData) => todoCounts([...openBoard(data), ...waitingNotes(data).map(asCard)]);

export function phoneStandCards(data: FieldData, standId: string): { cards: BoardCard[]; waiting: FieldNote[]; todo: number } {
  return { cards: openCardsFor(openBoard(data), standId), waiting: waitingNotes(data).filter((n) => n.standId === standId), todo: phoneTodos(data).get(standId) ?? 0 };
}

// A stand's to-dos, notes and ideas, with a box to add one. They're the same
// cards as on the camp's Action Board.
export function StandNotes(props: { data: FieldData; stand: FieldStand; onNote(note: FieldNote): void; onMessage(m: string): void }) {
  const { data, stand } = props;
  const [text, setText] = useState('');
  const { cards, waiting } = phoneStandCards(data, stand.id);
  const today = todayDate();
  const loggedBy = data.camp?.hunter ?? null;

  const add = (kind: 'work' | 'thought') => {
    if (!text.trim()) return;
    const at = new Date().toISOString();
    props.onNote({ id: crypto.randomUUID(), createdAt: at, updatedAt: at, deletedAt: null, kind, text: text.trim(), lat: stand.lat, lng: stand.lng, loggedBy, plot: null, standId: stand.id });
    setText('');
    props.onMessage(data.camp ? `Saved for ${stand.name}. It goes on the board as soon as you have signal.` : 'Saved on this phone. Send it to the hub from the Send tab.');
  };
  const checkOff = (card: BoardCard) => {
    if (!confirm(`Mark "${card.text.length > 80 ? `${card.text.slice(0, 79)}…` : card.text}" done?`)) return;
    props.onNote(checkOffNote(card, loggedBy));
    props.onMessage('Checked off. The hub moves it to Done as soon as you have signal.');
  };

  return (
    <div className="stand-notes">
      <h4>To do and notes</h4>
      {cards.length + waiting.length > 0 && (
        <ul className="note-list">
          {cards.map((card) => {
            const overdue = card.due && isOverdue(card.due.end, today);
            return (
              <li key={card.id}>
                {isTodo(card) && (
                  <span className="stand-flag" aria-hidden>
                    <Icon name="flag" size={16} />
                  </span>
                )}
                <div className="note-text">
                  <span>{card.text}</span>
                  <span className={overdue ? 'note-overdue' : 'field-hint'}>
                    {card.due ? `${overdue ? 'Overdue' : 'Due'}: ${card.due.label}` : [isTodo(card) ? 'To do' : NOTE_KINDS[card.kind], card.loggedBy].filter(Boolean).join(' · ')}
                  </span>
                </div>
                <button className="note-edit" onClick={() => checkOff(card)}>
                  Done
                </button>
              </li>
            );
          })}
          {waiting.map((n) => (
            <li key={n.id}>
              {n.kind === 'work' && (
                <span className="stand-flag" aria-hidden>
                  <Icon name="flag" size={16} />
                </span>
              )}
              <div className="note-text">
                <span>{n.text}</span>
                <span className="field-hint">{n.kind === 'work' ? 'To do' : NOTE_KINDS[n.kind]} · not on the board yet</span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <textarea className="note-input" rows={2} placeholder="Something to do, a note or an idea" value={text} onChange={(e) => setText(e.target.value)} aria-label={`Note for ${stand.name}`} />
      <div className="stand-note-add">
        <button disabled={!text.trim()} onClick={() => add('work')}>
          Add to do
        </button>
        <button disabled={!text.trim()} onClick={() => add('thought')}>
          Add note or idea
        </button>
      </div>
    </div>
  );
}
