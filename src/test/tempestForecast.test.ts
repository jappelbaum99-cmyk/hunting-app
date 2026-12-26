import { describe, expect, it } from 'vitest';

import type { StationHour } from '@/lib/station';
import { forecastRows, scoreForecasts, type TempestForecast } from '@/lib/tempestForecast';
import type { Forecast, ForecastHour } from '@/lib/weather';

const HOUR = 3600_000;
const NOW = Date.parse('2026-12-20T18:00:00Z');
const at = (n: number) => NOW + n * HOUR;
const span = Array.from({ length: 72 }, (_, i) => at(i));
const tempest: TempestForecast = { stationId: 7, fetchedAt: NOW, hours: span.map((time) => ({ time, tempF: 42, windMph: 5, gustMph: null, windFromDeg: null, rainIn: 0.01, rainChance: 0 })) };
const model = { fetchedAt: NOW, hours: span.map((time, i) => ({ time, tempF: 46, windMph: 12, precipIn: i / 100 }) as ForecastHour) } as Forecast;

describe('How the forecasts did', () => {
  it('notes what both say about 12 to 36 hours ahead, only when both are fresh', () => {
    const rows = forecastRows(tempest, model, NOW);
    expect(rows).toHaveLength(25);
    expect(rows[0]).toMatchObject({ time: at(12), madeAt: NOW, tempest: { tempF: 42 }, model: { tempF: 46, rainIn: 0.13 } });
    expect(forecastRows(tempest, { ...model, fetchedAt: NOW - 3 * HOUR }, NOW)).toEqual([]);
    expect(forecastRows(null, model, NOW)).toEqual([]);
  });

  it('scores them against the station once a day of hours has passed', () => {
    const rows = forecastRows(tempest, model, NOW);
    const hours = Array.from({ length: 48 }, (_, i) => ({ time: at(i), tempF: 40, windMph: 4, rainIn: 0.02 }) as StationHour);
    expect(scoreForecasts(rows, hours, at(20))).toBeNull();
    const score = scoreForecasts(rows, hours, at(40))!;
    expect(score.hours).toBe(25);
    expect(score.temp).toEqual({ tempest: 2, model: 6 });
    expect(score.wind).toEqual({ tempest: 1, model: 8 });
    expect(score.rain.station).toBeCloseTo(0.5);
    expect(score.rain.tempest).toBeCloseTo(0.25);
  });
});
