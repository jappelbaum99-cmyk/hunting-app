import { useState } from 'react';

import { Icon } from '@/components/Icon';
import { NOTE_KINDS } from '@/lib/actionBoard';
import { todayDate } from '@/lib/plotLog';
import { isOverdue } from '@/lib/schedules';
import { isTodo, openCardsFor } from '@/lib/standCards';
import type { ActionItem } from '@/types/models';

// A stand's own cards from the Action Board: what's to do and ideas for it, and
// a box to add one. The same cards show on the board.
export function StandBoardField(props: { standId: string; items: ActionItem[]; onAdd(text: string, todo: boolean): void; onChange(item: ActionItem): void }) {
  const [text, setText] = useState('');
  const cards = openCardsFor(props.items, props.standId);
  const today = todayDate();
  const add = (todo: boolean) => {
    if (!text.trim()) return;
    props.onAdd(text.trim(), todo);
    setText('');
  };

  return (
    <div className="field">
      <div className="field-label">To do and ideas</div>
      {cards.length > 0 && (
        <ul className="plot-log stand-cards">
          {cards.map((card) => {
            const overdue = card.schedule && isOverdue(card.schedule.dueEnd, today);
            return (
              <li key={card.id}>
                {isTodo(card) && (
                  <span className="stand-flag" title="To do">
                    <Icon name="flag" size={15} />
                  </span>
                )}
                <div className="plot-log-text">
                  <span className="row-title">{card.text}</span>
                  <span className={overdue ? 'plot-log-notes schedule-overdue' : 'row-detail'}>
                    {card.schedule ? `${overdue ? 'Overdue' : 'Due'}: ${card.schedule.dueLabel}` : [isTodo(card) ? 'To do' : NOTE_KINDS[card.kind], card.loggedBy].filter(Boolean).join(' · ')}
                  </span>
                </div>
                <button className="link" onClick={() => props.onChange({ ...card, status: 'done' })} aria-label={`Mark "${card.text}" done`}>
                  Done
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <textarea rows={2} placeholder="Something to do or an idea for this stand" value={text} onChange={(e) => setText(e.target.value)} aria-label="New card for this stand" />
      <div className="board-actions stand-card-add">
        <button disabled={!text.trim()} onClick={() => add(true)}>
          Add to do
        </button>
        <button disabled={!text.trim()} onClick={() => add(false)}>
          Add idea
        </button>
      </div>
      <div className="hint">These are on the Action Board too. A stand with something to do gets a flag.</div>
    </div>
  );
}
