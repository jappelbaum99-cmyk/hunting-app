import { useState, type ReactNode } from 'react';

import { askConfirm } from '@/components/ConfirmDialog';
import { Icon } from '@/components/Icon';
import { BOARD_LISTS, BOARD_STATUSES, NOTE_KINDS } from '@/lib/actionBoard';
import { todayDate } from '@/lib/plotLog';
import { isOverdue, PLACE_WORDS } from '@/lib/schedules';
import { cardStandId } from '@/lib/standCards';
import type { ActionItem, BoardFold, BoardStatus, NoteKind } from '@/types/models';

interface ActionBoardPanelProps {
  items: ActionItem[];
  // Stands a card can be for, by name.
  stands: { id: string; name: string }[];
  onAdd(kind: NoteKind, text: string, standId: string | null): void;
  onChange(item: ActionItem): void;
  onDelete(id: string): void;
  onShow(item: ActionItem): void;
  // Adds a stand at the card's spot.
  onMakeStand(item: ActionItem): void;
  onOpenStand(id: string): void;
  // Opens the area, section or stand a scheduled card belongs to.
  onOpenPlace(item: ActionItem): void;
  // Scheduled work still ahead (ComingUpList), shown between To do and Ideas.
  comingUp: ReactNode;
  comingUpCount: number;
  // The lists folded shut, kept in this hub's settings.
  closed: BoardFold[];
  onClosedChange(closed: BoardFold[]): void;
  onClose(): void;
}

const STATUSES = Object.keys(BOARD_STATUSES) as BoardStatus[];
const FOLDS: BoardFold[] = [...STATUSES, 'coming'];
const KINDS = Object.keys(NOTE_KINDS) as NoteKind[];

// All the work in one place: notes from phones and ideas added here, moved along
// from idea to to do to done, and scheduled work coming up.
export function ActionBoardPanel(props: ActionBoardPanelProps) {
  const [kind, setKind] = useState<NoteKind>('work');
  const [text, setText] = useState('');
  const [standId, setStandId] = useState('');
  const newestFirst = [...props.items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const done = newestFirst.filter((i) => i.status === 'done');
  const today = todayDate();
  const late = (i: ActionItem) => (i.schedule && isOverdue(i.schedule.dueEnd, today) ? 0 : 1);

  const add = () => {
    if (!text.trim()) return;
    props.onAdd(kind, text.trim(), standId || null);
    setText('');
    setStandId('');
  };

  // Each list folds open or shut from its heading; the header button does them all.
  const shown: BoardFold[] = [...STATUSES.filter((s) => props.items.some((i) => i.status === s)), 'coming'];
  const isOpen = (status: BoardFold) => !props.closed.includes(status);
  const toggle = (status: BoardFold) => props.onClosedChange(isOpen(status) ? [...props.closed, status] : props.closed.filter((s) => s !== status));
  const allOpen = shown.every(isOpen);
  const fold = (status: BoardFold, heading: string, count: number, body: ReactNode) => (
    <section className="sidebar-section" key={status}>
      <details className="board-fold" open={isOpen(status)}>
        <summary
          onClick={(e) => {
            // Opened and shut through settings, so it's remembered.
            e.preventDefault();
            toggle(status);
          }}
        >
          {heading} <span className="muted">· {count}</span>
        </summary>
        {body}
      </details>
    </section>
  );
  const listSection = (status: BoardStatus, heading: string, cards: ActionItem[]) =>
    fold(
      status,
      heading,
      cards.length,
      <ul className="board-list">
        {cards.map((item) => (
          <BoardCardRow key={item.id} item={item} {...props} />
        ))}
      </ul>,
    );

  return (
    <div className="forecast action-board">
      <div className="forecast-header">
        <button className="back" onClick={props.onClose}>
          ‹ Back
        </button>
        <h2>Action Board</h2>
        {shown.length > 1 && (
          <button className="link board-fold-all" onClick={() => props.onClosedChange(allOpen ? [...FOLDS] : [])}>
            {allOpen ? 'Collapse all' : 'Expand all'}
          </button>
        )}
      </div>

      <section className="sidebar-section">
        <div className="board-form">
          <select value={kind} onChange={(e) => setKind(e.target.value as NoteKind)} aria-label="Kind of note">
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {NOTE_KINDS[k]}
              </option>
            ))}
          </select>
          <textarea rows={2} placeholder="Add an idea or something to do" value={text} onChange={(e) => setText(e.target.value)} aria-label="New card" />
          <StandSelect stands={props.stands} value={standId} onChange={(id) => setStandId(id ?? '')} />
          <button className="primary" disabled={!text.trim()} onClick={add}>
            Add to board
          </button>
        </div>
      </section>

      {props.items.length === 0 && <p className="hint board-empty">Nothing here yet. Notes saved on the phone's Notes tab show up here.</p>}

      {BOARD_LISTS.map(({ status, heading }) => {
        // Overdue work comes first.
        const cards = newestFirst.filter((i) => i.status === status).sort((a, b) => late(a) - late(b));
        const list = cards.length === 0 ? null : listSection(status, heading, cards);
        // Coming up sits right under To do.
        return status === 'planned' ? [list, fold('coming', 'Coming up', props.comingUpCount, props.comingUp)] : list;
      })}

      {done.length > 0 && listSection('done', 'Done', done)}
    </div>
  );
}

// Which stand a card is for.
function StandSelect({ stands, value, onChange }: { stands: { id: string; name: string }[]; value: string; onChange(id: string | null): void }) {
  if (stands.length === 0) return null;
  return (
    <select value={stands.some((s) => s.id === value) ? value : ''} onChange={(e) => onChange(e.target.value || null)} aria-label="For which stand">
      <option value="">Not for one stand</option>
      {stands.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
    </select>
  );
}

function BoardCardRow({ item, ...props }: ActionBoardPanelProps & { item: ActionItem }) {
  const [editing, setEditing] = useState<string | null>(null);
  const hasSpot = item.lat !== null && item.lng !== null;
  const overdue = item.schedule && item.status !== 'done' && isOverdue(item.schedule.dueEnd, todayDate());
  const standId = cardStandId(item);
  const stand = props.stands.find((s) => s.id === standId);
  const canMakeStand = item.kind === 'stand' && hasSpot && !item.markerId && !stand;
  const byline = [item.loggedBy, new Date(item.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })].filter(Boolean).join(' · ');

  return (
    <li className="board-card">
      <div className="board-card-head">
        <span className="board-kind">{NOTE_KINDS[item.kind]}</span>
        <span className="muted">{byline}</span>
        <button
          className="icon"
          title="Remove"
          aria-label="Remove card"
          onClick={async () => {
            const question = item.schedule && item.status !== 'done' ? 'Skip this one? It comes back when the schedule next comes due.' : 'Remove this card from the board?';
            if (await askConfirm(question, { ok: item.schedule && item.status !== 'done' ? 'Skip' : 'Remove', danger: true })) props.onDelete(item.id);
          }}
        >
          <Icon name="close" size={14} />
        </button>
      </div>

      {editing === null ? (
        <button className="board-text" title="Click to edit" onClick={() => setEditing(item.text)}>
          {item.text}
        </button>
      ) : (
        <div className="board-edit">
          <textarea rows={3} value={editing} onChange={(e) => setEditing(e.target.value)} aria-label="Card text" autoFocus />
          {!item.schedule && <StandSelect stands={props.stands} value={item.standId ?? ''} onChange={(id) => props.onChange({ ...item, standId: id })} />}
          <div className="board-actions">
            <button
              className="primary"
              disabled={!editing.trim()}
              onClick={() => {
                props.onChange({ ...item, text: editing.trim() });
                setEditing(null);
              }}
            >
              Save
            </button>
            <button onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </div>
      )}

      {stand && (
        <button className="board-stand" title="Open this stand" onClick={() => props.onOpenStand(stand.id)}>
          <Icon name="stand" size={14} /> {stand.name}
        </button>
      )}

      {item.schedule && (
        <span className={overdue ? 'board-due overdue' : 'board-due'}>
          {overdue ? 'Overdue' : 'Due'}: {item.schedule.dueLabel}
        </span>
      )}

      <div className="status-chips board-status" role="radiogroup" aria-label="Status">
        {STATUSES.map((s) => (
          <button key={s} role="radio" aria-checked={item.status === s} className={item.status === s ? `active status-${s}` : ''} onClick={() => props.onChange({ ...item, status: s })}>
            {BOARD_STATUSES[s]}
          </button>
        ))}
      </div>

      {(hasSpot || item.markerId || item.schedule) && (
        <div className="board-actions">
          {item.schedule && !stand && <button onClick={() => props.onOpenPlace(item)}>Open {PLACE_WORDS[item.schedule.placeKind]}</button>}
          {hasSpot && <button onClick={() => props.onShow(item)}>Show on map</button>}
          {canMakeStand && <button onClick={() => props.onMakeStand(item)}>Make a stand</button>}
          {item.markerId && <button onClick={() => props.onOpenStand(item.markerId as string)}>Open stand</button>}
        </div>
      )}
    </li>
  );
}
