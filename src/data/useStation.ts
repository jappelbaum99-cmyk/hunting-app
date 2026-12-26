import { useCallback, useEffect, useRef, useState } from 'react';

import type { StationHour, StationInfo, StationNow } from '@/lib/station';

// The station sends a reading a minute; the closed card needs one far less often.
const OPEN_MS = 60_000;
const CLOSED_MS = 5 * 60_000;
const SYNC_MS = 15 * 60_000;
export const STATION_HISTORY_MS = 30 * 86_400_000;

export interface Station {
  // Undefined until the desktop app has answered; null when none is connected.
  info: StationInfo | null | undefined;
  now: StationNow | null;
  hours: StationHour[];
  // The saved history is being brought up to date.
  syncing: boolean;
  error: string | null;
  connect(token: string): Promise<void>;
  pick(stationId: number): Promise<void>;
  disconnect(): Promise<void>;
  refresh(): void;
}

// Electron puts its own words in front of errors from the desktop side.
const plain = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');

export function useStation(active: boolean): Station {
  const [info, setInfo] = useState<StationInfo | null | undefined>(undefined);
  const [now, setNow] = useState<StationNow | null>(null);
  const [hours, setHours] = useState<StationHour[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [nowError, setNowError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  // Answers for a station that's since been switched or disconnected are dropped.
  const current = useRef<number | null>(null);
  const stationId = info?.stationId ?? null;
  current.current = stationId;

  useEffect(() => {
    if (!window.hub) return setInfo(null);
    window.hub.tempestStatus().then(setInfo, (e: unknown) => {
      setInfo(null);
      setNowError(plain(e));
    });
  }, []);

  useEffect(() => {
    if (stationId === null) return;
    const load = () =>
      window.hub?.tempestLatest().then(
        (reading) => {
          if (current.current !== stationId) return;
          setNow(reading);
          setNowError(null);
        },
        (e: unknown) => current.current === stationId && setNowError(plain(e)),
      );
    void load();
    const timer = setInterval(() => void load(), active ? OPEN_MS : CLOSED_MS);
    return () => clearInterval(timer);
  }, [stationId, active, tick]);

  useEffect(() => {
    if (stationId === null) return;
    const read = async () => {
      const list = (await window.hub?.tempestHistory(Date.now() - STATION_HISTORY_MS, Date.now())) ?? [];
      if (current.current === stationId) setHours(list);
    };
    const run = async () => {
      setSyncing(true);
      try {
        // What's saved shows right away, then again with what's new.
        await read();
        await window.hub?.tempestSync();
        if (current.current === stationId) setSyncError(null);
      } catch (e) {
        if (current.current === stationId) setSyncError(plain(e));
      }
      await read().catch(() => undefined);
      if (current.current === stationId) setSyncing(false);
    };
    void run();
    const timer = setInterval(() => void run(), SYNC_MS);
    return () => clearInterval(timer);
  }, [stationId, tick]);

  const clear = () => {
    setNow(null);
    setHours([]);
    setNowError(null);
    setSyncError(null);
  };
  const wrap = async (work: Promise<StationInfo | null>) => {
    try {
      const next = await work;
      clear();
      setInfo(next);
      setTick((n) => n + 1);
    } catch (e) {
      throw new Error(plain(e));
    }
  };
  return {
    info,
    now,
    hours,
    syncing,
    error: nowError ?? syncError,
    connect: (token) => wrap(window.hub ? window.hub.tempestConnect(token) : Promise.reject(new Error('This works in the desktop app.'))),
    pick: (id) => wrap(window.hub!.tempestPick(id)),
    disconnect: () => wrap(window.hub!.tempestDisconnect().then(() => null)),
    refresh: useCallback(() => setTick((n) => n + 1), []),
  };
}
