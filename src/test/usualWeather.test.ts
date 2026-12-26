import { describe, expect, it } from 'vitest';

import { placeFrom } from '@/lib/trails';
import { averageYears, usualAt, usualCovers, usualOver, type UsualWeather } from '@/lib/usualWeather';
import type { ForecastHour } from '@/lib/weather';

const HOUR = 3600_000;
const LENGTH = 39;
const season = (year: number, tempOf: (day: number, hour: number) => number, rain = 0.01) => {
  const first = new Date(year, 10, 25).getTime();
  const hours: ForecastHour[] = [];
  for (let day = -4; day < LENGTH + 4; day++)
    for (let h = 0; h < 24; h++) hours.push({ time: new Date(year, 10, 25 + day, h).getTime(), tempF: tempOf(day, h), windMph: 6, gustMph: 0, windFromDeg: 0, precipChance: 0, precipIn: rain, humidity: 0, cloudCover: 0, pressureHpa: 0 });
  return { first, hours };
};

describe("What's usual for a day", () => {
  const days = averageYears([season(2024, (d, h) => 40 - d / 2 + h / 2), season(2025, (d, h) => 50 - d / 2 + h / 2)], LENGTH)!;
  const from = new Date(2026, 10, 25).getTime();
  const usual: UsualWeather = { from, fetchedAt: 0, years: [2024, 2025], grid: null, days };
  const time = new Date(2026, 11, 5, 14).getTime();

  it('averages the same dates across years', () => {
    expect(days.length).toBe(LENGTH);
    expect(days[10].temp[14]).toBeCloseTo(45 - 5 + 7);
    expect(days[10].lowF).toBeCloseTo(40);
    expect(days[10].highF).toBeCloseTo(51.5);
    expect(days[10].rainIn).toBeCloseTo(0.24);
    expect(usualAt(usual, time)!.tempF).toBeCloseTo(47);
    expect(usualAt(usual, new Date(2026, 9, 1).getTime())).toBeNull();
    expect(usualAt(null, time)).toBeNull();
  });

  it('rolls up the hours compared, and knows when it runs out', () => {
    const times = Array.from({ length: 48 }, (_, i) => new Date(2026, 11, 5).getTime() + i * HOUR);
    const over = usualOver(usual, times)!;
    expect(over.rainIn).toBeCloseTo(0.48);
    expect(over.lowF).toBeCloseTo(39.75);
    expect(over.windMph).toBeCloseTo(6);
    expect(usualOver(usual, [new Date(2026, 9, 1).getTime()])).toBeNull();
    expect(usualCovers(usual, new Date(2026, 11, 26, 9).getTime())).toBe(true);
    expect(usualCovers(usual, new Date(2027, 0, 3).getTime())).toBe(false);
  });

  it('leaves out years without enough of the dates', () => {
    expect(averageYears([{ first: from, hours: [] }], LENGTH)).toBeNull();
  });

  it('says where a point is', () => {
    expect(placeFrom([-92, 38], [-92.005, 38])).toBe('within a mile of');
    expect(placeFrom([-92, 38], [-92, 38.0435])).toBe('about 3 miles N of');
    expect(placeFrom([-92, 38], [-92.06, 37.955])).toBe('about 5 miles SW of');
  });
});
