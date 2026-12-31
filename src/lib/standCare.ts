// Yearly maintenance for stands: common jobs for each type of stand, and
// putting one stand's jobs on the others like it.
import { liveSchedules, scheduleTitle } from '@/lib/schedules';
import type { MapMarker, MarkerType, WorkSchedule } from '@/types/models';

export interface CareJob {
  detail: string;
  startMonth: number;
  endMonth: number;
}

const TRIM_LANES: CareJob = { detail: 'Trim shooting lanes', startMonth: 7, endMonth: 8 };
const TREE_STAND: CareJob[] = [{ detail: 'Check straps and pads', startMonth: 8, endMonth: 8 }, TRIM_LANES];
const JOBS: Partial<Record<MarkerType, CareJob[]>> = {
  stand: TREE_STAND,
  blind: [{ detail: 'Check roof, windows and tie-downs', startMonth: 8, endMonth: 8 }, { detail: 'Clear wasps and mice', startMonth: 8, endMonth: 8 }, TRIM_LANES],
  platform: [{ detail: 'Check boards, bolts and ladder', startMonth: 8, endMonth: 8 }, TRIM_LANES],
};

const sameJob = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Common jobs for this type of stand that it doesn't have yet.
export function suggestedCare(type: MarkerType, schedules: WorkSchedule[] | undefined): CareJob[] {
  const have = liveSchedules({ schedules }).map(scheduleTitle);
  return (JOBS[type] ?? TREE_STAND).filter((job) => !have.some((h) => sameJob(h, job.detail)));
}

export function careSchedule(job: CareJob, id: string = crypto.randomUUID(), at = new Date().toISOString()): WorkSchedule {
  return { id, work: 'other', detail: job.detail, everyYears: 1, startMonth: job.startMonth, endMonth: job.endMonth, lastDone: null, handledSeason: null, createdAt: at, deletedAt: null };
}

// The other stands of the same type missing any of this stand's jobs, with
// those jobs added. Each gets its own copy, so it's checked off on its own.
export function copyCare(from: MapMarker, markers: MapMarker[], newId: () => string = () => crypto.randomUUID(), at = new Date().toISOString()): MapMarker[] {
  const jobs = liveSchedules(from);
  return markers.flatMap((m) => {
    if (m.id === from.id || m.type !== from.type || m.deletedAt) return [];
    const have = liveSchedules(m).map(scheduleTitle);
    const missing = jobs.filter((j) => !have.some((h) => sameJob(h, scheduleTitle(j))));
    if (missing.length === 0) return [];
    return [{ ...m, schedules: [...(m.schedules ?? []), ...missing.map((j) => ({ ...j, id: newId(), lastDone: null, handledSeason: null, createdAt: at }))] }];
  });
}
