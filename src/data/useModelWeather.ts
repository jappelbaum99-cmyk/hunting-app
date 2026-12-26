import { useEffect, useState } from 'react';

import { fetchForecast, type Forecast } from '@/lib/weather';

const STALE_MS = 60 * 60_000;
const DAYS = 31;
// And a little ahead, beside Tempest's own forecast.
const DAYS_AHEAD = 3;
// What Open-Meteo picks for the US anyway (NOAA's), named so the tab can say so for sure.
const NOAA_US = 'gfs_seamless';

const localDate = (time: number) => {
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export interface ModelWeather {
  forecast: Forecast | null;
  error: string | null;
}

// Open-Meteo's estimate of the last month and next few days at the weather station, to hold the
// station's own readings against. Fetched while it's needed, once an hour.
export function useModelWeather(at: { lat?: number | null; lng?: number | null } | null | undefined, active: boolean): ModelWeather {
  // About half a mile, so a small move of the station doesn't fetch again.
  const lat = typeof at?.lat === 'number' ? Math.round(at.lat * 100) / 100 : null;
  const lng = typeof at?.lng === 'number' ? Math.round(at.lng * 100) / 100 : null;
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const mine = forecast && forecast.lat === lat && forecast.lng === lng ? forecast : null;
  const fetchedAt = mine?.fetchedAt ?? 0;

  useEffect(() => {
    if (!active || lat === null || lng === null) return;
    const left = fetchedAt + STALE_MS - Date.now();
    if (left > 0) {
      const timer = setTimeout(() => setTick((n) => n + 1), left);
      return () => clearTimeout(timer);
    }
    const controller = new AbortController();
    fetchForecast(lat, lng, controller.signal, { start: localDate(Date.now() - DAYS * 86_400_000), end: localDate(Date.now() + DAYS_AHEAD * 86_400_000) }, 0, NOAA_US).then(
      (f) => {
        setForecast(f);
        setError(null);
      },
      (e: unknown) => !controller.signal.aborted && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => controller.abort();
  }, [active, lat, lng, fetchedAt, tick]);

  return { forecast: mine, error };
}
