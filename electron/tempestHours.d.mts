import type { StationHour, StationNow } from '../src/lib/station';

export function seaLevel(mb: number, meters: number): number;
export function toHours(rows: unknown[], elevationM: number): StationHour[];
export function toNow(obs: Record<string, number | null>): StationNow;
