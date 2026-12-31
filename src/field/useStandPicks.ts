import { useEffect, useMemo, useState } from 'react';

import type { FieldData, FieldStand } from '@/field/fieldData';
import { saveTilesQuietly, turnOnSavedTiles } from '@/field/tileStore';
import { useFieldWeather } from '@/field/useFieldWeather';
import { boundsOf } from '@/lib/geo';
import { reachInto } from '@/lib/scentReach';
import { rateThroughSit } from '@/lib/sitRating';
import { rateStands, sitsFor, sortRated, type RatedStand, type Sit } from '@/lib/standRating';
import { THERMAL_RADIUS_M, thermalAt, withThermals, type ThermalState } from '@/lib/thermals';
import { metersBetween } from '@/lib/trails';
import { weatherAt, type Forecast, type ForecastHour } from '@/lib/weather';
import { elevationAt, elevationReady, elevationUrls, keepLoadingElevation } from '@/map/elevation';

// Stands this close share one forecast.
const SAME_WEATHER_M = 8000;
// A saved forecast from farther than this isn't used for these stands.
const WRONG_PLACE_DEG = 0.12;
const STEP_MS = 5 * 60_000;

export interface StandPlace {
  id: string;
  name: string;
  stands: FieldStand[];
  lat: number;
  lng: number;
}

export type FieldRated = RatedStand<FieldStand>;

export interface StandPicks {
  places: StandPlace[];
  place: StandPlace | null;
  onPlace(id: string): void;
  forecast: Forecast | null;
  // The saved forecast has run out.
  expired: boolean;
  offline: boolean;
  sits: Sit[];
  sit: Sit | null;
  onSit(id: string): void;
  time: number;
  onTime(time: number): void;
  hour: ForecastHour | null;
  // On flat open ground, for the summary line.
  thermal: ThermalState | null;
  // Rated through the picked hunt, best first; empty when not wanted.
  rated: FieldRated[];
  // Rated for right now.
  now: FieldRated[];
  // Whether the lay of the land around the stands is in, for thermals.
  land: boolean;
  // The hub has said which areas are bedding.
  beddingKnown: boolean;
}

// Stands grouped into places near enough to share a forecast, named for the property there.
function placesOf(data: FieldData): StandPlace[] {
  const groups: FieldStand[][] = [];
  for (const s of data.stands) {
    const group = groups.find((g) => metersBetween([g[0].lng, g[0].lat], [s.lng, s.lat]) < SAME_WEATHER_M);
    if (group) group.push(s);
    else groups.push([s]);
  }
  return groups.map((stands) => {
    const lat = stands.reduce((t, s) => t + s.lat, 0) / stands.length;
    const lng = stands.reduce((t, s) => t + s.lng, 0) / stands.length;
    const names = (data.map?.properties ?? [])
      .filter((p) => {
        const [w, s, e, n] = boundsOf(p.boundary);
        return stands.some((x) => x.lng >= w && x.lng <= e && x.lat >= s && x.lat <= n);
      })
      .map((p) => p.name)
      .filter(Boolean);
    return { id: stands[0].id, name: names.join(' and ') || `Around ${stands[0].name}`, stands, lat, lng };
  });
}

// The phone's hunt forecast: each stand rated Good, Maybe or Bad through a
// morning, an evening or the next few hours, by wind and thermals, the same
// way the hub does it. All worked out on the phone, so once the forecast and
// the land around the stands are saved it needs no signal.
export function useStandPicks(data: FieldData, here: { lat: number; lng: number } | null, want: { picks: boolean; now: boolean }): StandPicks {
  const places = useMemo(() => placesOf(data), [data.stands, data.map]);
  const [placeId, setPlaceId] = useState<string | null>(null);
  // The place picked, else the closest one, else the first.
  const closest = here && places.length > 1 ? [...places].sort((a, b) => metersBetween([here.lng, here.lat], [a.lng, a.lat]) - metersBetween([here.lng, here.lat], [b.lng, b.lat]))[0] : null;
  const place = places.find((p) => p.id === placeId) ?? closest ?? places[0] ?? null;

  const { forecast: saved, offline } = useFieldWeather(place, 'hunting-hub-field-picks-weather');
  const right = saved && place && Math.abs(saved.lat - place.lat) < WRONG_PLACE_DEG && Math.abs(saved.lng - place.lng) < WRONG_PLACE_DEG ? saved : null;

  // The clock, in five minute steps.
  const [now, setNow] = useState(() => Math.floor(Date.now() / STEP_MS) * STEP_MS);
  useEffect(() => {
    const tick = () => setNow(Math.floor(Date.now() / STEP_MS) * STEP_MS);
    const timer = setInterval(tick, 30_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  const expired = !!right && right.hours[right.hours.length - 1].time < now;
  const forecast = right && !expired ? right : null;

  // Land around the stands, saved on the phone soon after the page opens (while
  // there's signal), and read in when a forecast is showing.
  const spots = useMemo(() => (place?.stands ?? []).map((s) => [s.lng, s.lat] as [number, number]), [place]);
  const spotsKey = spots.map((p) => p.join(',')).join(';');
  const wanted = want.picks || want.now;
  const [landTick, setLandTick] = useState(0);
  useEffect(() => {
    if (!spots.length) return;
    turnOnSavedTiles();
    const stop = new AbortController();
    const timer = setTimeout(() => void saveTilesQuietly(elevationUrls(spots, THERMAL_RADIUS_M), stop.signal), 8000);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [spotsKey, offline]);
  useEffect(() => {
    if (!wanted || !spots.length) return;
    turnOnSavedTiles();
    return keepLoadingElevation(spots, THERMAL_RADIUS_M, () => setLandTick((n) => n + 1));
  }, [wanted, spotsKey]);

  const areas = useMemo(() => (data.map?.areas ?? []).filter((a) => a.scent), [data.map]);
  const reachOf = useMemo(() => reachInto(areas), [areas]);
  const stands = place?.stands ?? [];

  const sits = useMemo(() => (forecast ? sitsFor(forecast, now) : []), [forecast, now]);
  const [sitId, setSitId] = useState('now');
  const sit = sits.find((s) => s.id === sitId) ?? sits[0] ?? null;
  const [pickedTime, setPickedTime] = useState<number | null>(null);
  const time = sit ? Math.min(sit.end, Math.max(sit.start, pickedTime ?? sit.peak)) : now;

  const rateAt = (at: number): FieldRated[] => (forecast ? withThermals(rateStands(stands, weatherAt(forecast, at), areas), forecast, at, elevationAt, reachOf) : []);
  const through = useMemo(
    () => (want.picks && forecast && sit ? rateThroughSit(stands, forecast, sit, areas, elevationAt, reachOf) : null),
    [want.picks, forecast, sit?.id, sit?.start, place, areas, reachOf, landTick],
  );
  const rated = useMemo(
    () =>
      through
        ? sortRated(
            rateAt(time).map((r) => {
              const summary = through[r.stand.id];
              return summary ? { ...r, rating: summary.rating, sit: summary } : r;
            }),
          )
        : [],
    [through, time],
  );
  const nowRated = useMemo(() => (want.now ? rateAt(now) : []), [want.now, forecast, now, place, areas, reachOf, landTick]);

  return {
    places,
    place,
    onPlace: setPlaceId,
    forecast,
    expired,
    offline,
    sits,
    sit,
    onSit: (id) => {
      setSitId(id);
      setPickedTime(null);
    },
    time,
    onTime: setPickedTime,
    hour: useMemo(() => (forecast ? weatherAt(forecast, time) : null), [forecast, time]),
    thermal: useMemo(() => (forecast && want.picks ? thermalAt(forecast, time) : null), [forecast, time, want.picks]),
    rated,
    now: nowRated,
    land: landTick >= 0 && elevationReady(spots, THERMAL_RADIUS_M),
    beddingKnown: !data.map || data.map.areas.every((a) => a.scent !== undefined),
  };
}
