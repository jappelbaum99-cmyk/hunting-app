import { useEffect, useState } from 'react';

import { fetchUsual, usualCovers, type UsualWeather } from '@/lib/usualWeather';

const KEY = 'hunting-hub-usual-weather';
// Past years don't change, so once a week is plenty. Kept so it shows with no signal.
interface Saved {
  lat: number;
  lng: number;
  usual: UsualWeather;
}

function load(lat: number, lng: number): UsualWeather | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
    return saved && saved.lat === lat && saved.lng === lng && usualCovers(saved.usual, Date.now()) ? saved.usual : null;
  } catch {
    return null;
  }
}

// What's usual for these days at the station. Null while it loads or if it can't
// be had; the comparison shows without it.
export function useUsualWeather(at: { lat: number; lng: number } | null): UsualWeather | null {
  const [usual, setUsual] = useState<{ key: string; value: UsualWeather } | null>(null);
  const lat = at?.lat ?? null;
  const lng = at?.lng ?? null;
  const key = `${lat},${lng}`;
  useEffect(() => {
    if (lat === null || lng === null) return;
    const saved = load(lat, lng);
    if (saved) return setUsual({ key, value: saved });
    const controller = new AbortController();
    fetchUsual(lat, lng, Date.now(), controller.signal).then(
      (value) => {
        if (controller.signal.aborted) return;
        setUsual({ key, value });
        try {
          localStorage.setItem(KEY, JSON.stringify({ lat, lng, usual: value } satisfies Saved));
        } catch {
          // Storage full: it still shows until the page closes.
        }
      },
      () => undefined,
    );
    return () => controller.abort();
  }, [lat, lng, key]);
  return usual?.key === key ? usual.value : null;
}
