import { useState, type ReactNode } from 'react';

import { askConfirm } from '@/components/ConfirmDialog';
import { Icon } from '@/components/Icon';
import { ScheduleForm } from '@/components/ScheduleForm';
import { formatPlotDate, todayDate } from '@/lib/plotLog';
import { cadenceLabel, isOverdue, liveSchedules, nextDue, scheduleTitle, windowLabel } from '@/lib/schedules';
import type { WorkSchedule } from '@/types/models';

// Work that repeats on this area, section or stand. Each one puts a To do card on the
// Action Board as it comes due.
export function SchedulesField({
  schedules,
  stand = false,
  extra,
  onChange,
}: {
  schedules: WorkSchedule[] | undefined;
  // A stand's yearly maintenance: jobs are named, with no land work to pick from.
  stand?: boolean;
  // Shown under the list while nothing is being edited.
  extra?: ReactNode;
  onChange(schedules: WorkSchedule[]): void;
}) {
  // The schedule being changed, or 'new' while adding one.
  const [editing, setEditing] = useState<WorkSchedule | 'new' | null>(null);
  const today = todayDate();
  const list = liveSchedules({ schedules });

  return (
    <div className="field">
      <div className="field-label">{stand ? 'Yearly maintenance' : 'Schedule'}</div>
      {list.length > 0 && (
        <ul className="plot-log schedule-list">
          {list.map((s) => {
            const due = nextDue(s, today);
            return (
              <li key={s.id}>
                <div className="plot-log-text">
                  <span className="row-title">{scheduleTitle(s)}</span>
                  <span className="row-detail">
                    {cadenceLabel(s)} · {windowLabel(s)}
                  </span>
                  <span className={`plot-log-notes${isOverdue(due.end, today) ? ' schedule-overdue' : ''}`}>
                    {isOverdue(due.end, today) ? 'Overdue' : 'Next'}: {due.label}
                    {s.lastDone ? ` · last done ${formatPlotDate(s.lastDone)}` : ''}
                  </span>
                </div>
                <button className="link" onClick={() => setEditing(s)}>
                  Edit
                </button>
                <button
                  className="icon"
                  title="Remove"
                  aria-label={`Remove ${scheduleTitle(s)} schedule`}
                  onClick={async () => {
                    if (await askConfirm(`Stop the "${scheduleTitle(s)}" schedule? Cards already on the Action Board stay there.`, { ok: 'Stop', danger: true })) {
                      onChange((schedules ?? []).map((other) => (other.id === s.id ? { ...other, deletedAt: new Date().toISOString() } : other)));
                      if (editing !== 'new' && editing?.id === s.id) setEditing(null);
                    }
                  }}
                >
                  <Icon name="close" size={16} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {editing === null ? (
        <>
          {extra}
          <button className="schedule-add" onClick={() => setEditing('new')}>
            {stand ? '+ Add your own' : '+ Add a schedule'}
          </button>
        </>
      ) : (
        <ScheduleForm
          key={editing === 'new' ? 'new' : editing.id}
          stand={stand}
          schedule={editing === 'new' ? null : editing}
          onSave={(saved) => {
            onChange(editing === 'new' ? [...(schedules ?? []), saved] : (schedules ?? []).map((s) => (s.id === saved.id ? saved : s)));
            setEditing(null);
          }}
          onCancel={() => setEditing(null)}
        />
      )}
    </div>
  );
}
