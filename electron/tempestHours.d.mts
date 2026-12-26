import type { StationHour, StationNow } from '../src/lib/station';
import type { TempestHour } from '../src/lib/tempestForecast';

export function seaLevel(mb: number, meters: number): number;
export function toHours(rows: unknown[], elevationM: number): StationHour[];
export function toNow(obs: Record<string, number | null>): StationNow;
export const FORECAST_UNITS: Record<string, string>;
export function toForecastHours(hourly: unknown): TempestHour[];
