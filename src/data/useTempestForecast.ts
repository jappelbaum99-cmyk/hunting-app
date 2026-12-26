import { useEffect, useState } from 'react';

import { forecastRows, type ForecastRow, type TempestForecast } from '@/lib/tempestForecast';
import type { Forecast } from '@/lib/weather';

const EVERY_MS = 30 * 60_000;

export interface TempestOutlook {
  forecast: TempestForecast | null;
  // What it and the public weather said about a day ahead, for the last month.
  log: ForecastRow[];
}

// Tempest's own forecast on the hub, and the record of how the forecasts did,
// which is added to whenever the hub is running.
export function useTempestForecast(stationId: number | null, model: Forecast | null): TempestOutlook {
  const [forecast, setForecast] = useState<TempestForecast | null>(null);
  const [log, setLog] = useState<{ stationId: number; rows: ForecastRow[] } | null>(null);
  const mine = forecast?.stationId === stationId ? forecast : null;

  useEffect(() => {
    if (stationId === null || !window.hub) return;
    let stopped = false;
    // It's an extra: without it the tab shows everything else.
    const load = () => void window.hub?.tempestForecast().then((f) => !stopped && setForecast(f), () => undefined);
    load();
    const timer = setInterval(load, EVERY_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [stationId]);

  useEffect(() => {
    if (stationId === null || !window.hub) return;
    let stopped = false;
    void window.hub.tempestLogForecast(forecastRows(mine, model, Date.now())).then((rows) => !stopped && setLog({ stationId, rows }), () => undefined);
    return () => {
      stopped = true;
    };
  }, [stationId, mine, model]);

  return { forecast: mine, log: log && log.stationId === stationId ? log.rows : [] };
}
