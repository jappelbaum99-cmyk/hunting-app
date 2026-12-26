import { useCallback, useEffect, useRef, useState } from 'react';

import type { CampWeather, StationHour, StationNow, StationPressure } from '@/lib/station';
import { addToHistory, feedGaps, fetchFeedHours, fetchFeedNow, weatherAddress, type FeedHistory, type FeedNow } from '@/lib/stationFeed';

const KEY = 'hunting-hub-field-station';
const NOW_MS = 60_000;
const HISTORY_MS = 10 * 60_000;
const DAY = 86_400;
const KEEP_DAYS = 31;

interface Saved {
  address: string;
  latest: FeedNow | null;
  history: FeedHistory | null;
}

function load(address: string | null): Saved | null {
  if (!address) return null;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
    return saved?.address === address ? saved : null;
  } catch {
    return null;
  }
}

function store(saved: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    // Storage full: it still shows until the page closes.
  }
}

export interface StationFeed {
  name: string;
  reading: StationNow;
  hours: StationHour[];
  // Worked out by the hub, when the readings came from one.
  trend: StationPressure | null;
  // About where it is, from the hub, for Open-Meteo beside it.
  near: { lat: number; lng: number } | null;
  // Straight from the station's web address, so older days can be asked for.
  direct: boolean;
}

// The station for this phone: straight from the weather address when the camp
// has one, else (or if that's behind) the last reading a hub sent. What's been
// seen is kept, so it still shows with no signal.
export function useStationFeed(camp: { address: string | null; weather: CampWeather | null }, active: boolean, days: number): { feed: StationFeed | null; loading: boolean; error: string | null; refresh(): void } {
  const address = weatherAddress(camp.address);
  const [saved, setSaved] = useState<Saved | null>(() => load(address));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [tick, setTick] = useState(0);
  const latest = useRef(saved);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    if (latest.current?.address !== address) {
      latest.current = load(address);
      setSaved(latest.current);
    }
    setError(null);
    if (!address || !active || !online) return;
    const controller = new AbortController();
    const { signal } = controller;
    const keep = (change: Partial<Saved>) => {
      latest.current = { address, latest: null, history: null, ...latest.current, ...change };
      store(latest.current);
      setSaved(latest.current);
    };
    let busy = false;
    let historyAt = 0;
    const run = async () => {
      // A phone in a pocket doesn't need the weather.
      if (busy || document.hidden) return;
      busy = true;
      try {
        const now = await fetchFeedNow(address, signal);
        const same = latest.current?.history?.stationId === now.stationId;
        keep({ latest: now, ...(same ? {} : { history: null }) });
        if (Date.now() - historyAt > HISTORY_MS) {
          setLoading(true);
          const time = Math.floor(Date.now() / 1000);
          for (const gap of feedGaps(latest.current?.history ?? null, time - days * DAY, time)) {
            const hours = await fetchFeedHours(address, gap.start, gap.end, now.elevationM, signal);
            keep({ history: addToHistory(latest.current?.history ?? null, now.stationId, gap, hours, time - KEEP_DAYS * DAY) });
          }
          historyAt = Date.now();
        }
        setError(null);
      } catch (e) {
        if (!signal.aborted) setError(e instanceof Error ? e.message : String(e));
      } finally {
        busy = false;
        if (!signal.aborted) setLoading(false);
      }
    };
    void run();
    const again = () => void run();
    const timer = setInterval(again, NOW_MS);
    document.addEventListener('visibilitychange', again);
    return () => {
      controller.abort();
      setLoading(false);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', again);
    };
  }, [address, active, online, days, tick]);

  const direct = address && saved?.address === address ? saved.latest : null;
  const sent = camp.weather;
  let feed: StationFeed | null = null;
  if (direct && !(sent && sent.now.time > direct.now.time)) feed = { name: direct.name, reading: direct.now, hours: saved?.history?.hours ?? [], trend: null, near: sent && sent.stationId === direct.stationId ? (sent.near ?? null) : null, direct: true };
  else if (sent) {
    // The hub sends only the last day, without each hour's low and high.
    const hours = sent.hours.map((h) => ({ ...h, lowF: h.tempF, highF: h.tempF, humidity: null, pressureHpa: null, sunWm2: null, strikes: 0 }));
    const own = direct && direct.stationId === sent.stationId ? (saved?.history?.hours ?? []) : [];
    const times = new Set(own.map((h) => h.time));
    feed = { name: sent.name, reading: sent.now, hours: [...own, ...hours.filter((h) => !times.has(h.time))].sort((a, b) => a.time - b.time), trend: sent.pressure, near: sent.near ?? null, direct: !!address };
  }
  return { feed, loading, error, refresh: useCallback(() => setTick((n) => n + 1), []) };
}
