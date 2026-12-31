import { Icon } from '@/components/Icon';
import type { FieldData } from '@/field/fieldData';
import { checkOffNote, NOTE_KINDS, type BoardCard } from '@/lib/actionBoard';
import { todayDate } from '@/lib/plotLog';
import { isOverdue } from '@/lib/schedules';
import type { FieldNote } from '@/types/models';

// The stand a card or note is for.
export function StandTag({ data, standId }: { data: FieldData; standId?: string | null }) {
  const stand = standId ? data.stands.find((s) => s.id === standId) : undefined;
  if (!stand) return null;
  return (
    <span className="stand-tag">
      <Icon name="stand" size={14} /> {stand.name}
    </span>
  );
}

// The camp's Action Board, as the hub last published it: To do, Coming up,
// Ideas and recent Done. Anyone in camp can check a card off; that goes to the
// hub as a note, the same way other notes do, and waits on the phone with no signal.
export function BoardSection(props: { data: FieldData; onCheckOff(note: FieldNote): void; onMessage(m: string): void }) {
  const { data } = props;
  const board = data.campBoard ?? null;
  if (!data.camp) return null;
  if (!board) {
    return (
      <section className="field-card note-section">
        <h3>Action Board</h3>
        <p className="field-hint">The board shows here once the hub that runs your camp has opened with this version.</p>
      </section>
    );
  }

  const today = todayDate();
  // Check-offs still on this phone, by card.
  const checking = new Set(data.notes.map((n) => n.done).filter(Boolean));
  const late = (c: BoardCard) => (c.due && isOverdue(c.due.end, today) ? 0 : 1);
  const todo = board.cards.filter((c) => c.status === 'planned').sort((a, b) => late(a) - late(b));
  const ideas = board.cards.filter((c) => c.status === 'idea');
  const done = board.cards.filter((c) => c.status === 'done');

  const checkOff = (card: BoardCard) => {
    if (!confirm(`Mark "${card.text.length > 80 ? `${card.text.slice(0, 79)}…` : card.text}" done?`)) return;
    props.onCheckOff(checkOffNote(card, data.camp?.hunter ?? null));
    props.onMessage('Checked off. The hub moves it to Done as soon as you have signal.');
  };

  const cardRow = (card: BoardCard) => {
    const overdue = card.due && card.status !== 'done' && isOverdue(card.due.end, today);
    const byline = [card.loggedBy, new Date(card.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })].filter(Boolean).join(' · ');
    return (
      <li key={card.id}>
        <div className="note-text">
          <strong>{NOTE_KINDS[card.kind]}</strong>
          <span>{card.text}</span>
          <StandTag data={data} standId={card.standId} />
          {card.due && <span className={overdue ? 'note-overdue' : 'field-hint'}>{`${overdue ? 'Overdue' : 'Due'}: ${card.due.label}`}</span>}
          <span className="field-hint">{byline}</span>
        </div>
        {card.status !== 'done' &&
          (checking.has(card.id) ? (
            <span className="board-checking">Checked off</span>
          ) : (
            <button className="note-edit" onClick={() => checkOff(card)}>
              Done
            </button>
          ))}
      </li>
    );
  };

  return (
    <section className="field-card note-section">
      <h3>Action Board</h3>
      {board.cards.length === 0 && board.coming.length === 0 && <p className="field-hint">Nothing on the board yet.</p>}
      {todo.length > 0 && (
        <div className="board-group">
          <h4>To do · {todo.length}</h4>
          <ul className="note-list">{todo.map(cardRow)}</ul>
        </div>
      )}
      {board.coming.length > 0 && (
        <details className="board-group board-fold">
          <summary>Coming up · {board.coming.length}</summary>
          <ul className="note-list">
            {board.coming.map((row, i) => (
              <li key={i}>
                <div className="note-text">
                  <strong>{row.title}</strong>
                  <span className="field-hint">{`${row.place} · ${row.when}`}</span>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
      {ideas.length > 0 && (
        <div className="board-group">
          <h4>Ideas · {ideas.length}</h4>
          <ul className="note-list">{ideas.map(cardRow)}</ul>
        </div>
      )}
      {done.length > 0 && (
        <details className="board-group board-fold">
          <summary>Done · {done.length}</summary>
          <ul className="note-list">{done.map(cardRow)}</ul>
        </details>
      )}
    </section>
  );
}
