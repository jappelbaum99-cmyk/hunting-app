import { askConfirm } from '@/components/ConfirmDialog';
import { SchedulesField } from '@/components/SchedulesField';
import { liveSchedules, windowLabel } from '@/lib/schedules';
import { careSchedule, copyCare, suggestedCare } from '@/lib/standCare';
import type { MapMarker } from '@/types/models';

// A stand's yearly maintenance, like checking straps every August. As a job
// comes due it goes on the Action Board as a To do card and flags the stand.
export function StandCareField(props: { stand: MapMarker; typeLabel: string; markers: MapMarker[]; onChange(stand: MapMarker): void; onCopy(stands: MapMarker[]): void }) {
  const { stand } = props;
  const jobs = suggestedCare(stand.type, stand.schedules);
  const others = liveSchedules(stand).length ? copyCare(stand, props.markers) : [];

  return (
    <SchedulesField
      stand
      schedules={stand.schedules}
      onChange={(schedules) => props.onChange({ ...stand, schedules })}
      extra={
        <>
          {jobs.length > 0 && (
            <div className="care-jobs">
              {jobs.map((job) => {
                const schedule = careSchedule(job, 'preview');
                return (
                  <button key={job.detail} onClick={() => props.onChange({ ...stand, schedules: [...(stand.schedules ?? []), careSchedule(job)] })}>
                    + {job.detail} <span className="muted">{windowLabel(schedule)}</span>
                  </button>
                );
              })}
            </div>
          )}
          {others.length > 0 && (
            <button
              className="link care-copy"
              onClick={async () => {
                const names = others.map((m) => m.name);
                const list = names.length > 6 ? `${names.slice(0, 6).join(', ')} and ${names.length - 6} more` : names.join(', ');
                if (await askConfirm(`Add this maintenance to ${list}? Anything they already have stays as it is.`, { ok: 'Add' })) props.onCopy(copyCare(stand, props.markers));
              }}
            >
              Add these to {others.length === 1 ? others[0].name : `the ${others.length} other "${props.typeLabel}" pins`}
            </button>
          )}
        </>
      }
    />
  );
}
