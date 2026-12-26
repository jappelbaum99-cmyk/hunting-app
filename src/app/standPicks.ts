import booleanIntersects from '@turf/boolean-intersects';
import { useHubData } from '@/data/HubDataProvider';
import { useForecast } from '@/data/useForecast';
import { DEFAULT_RUT_PEAK, FORECAST_USES_LOCAL_DATA, scoreWindow, standOpportunity, summarizeCameras, type Opportunity, type WindowScore } from '@/lib/deerActivity';
import { compassPointOf, rateStands, sitsFor, sortRated, type Sit, type StandRating } from '@/lib/standRating';
import { rateThroughSit, type SitSummary } from '@/lib/sitRating';
import { areaTypeInfo } from '@/lib/styles';
import { hourAt, weatherAt, type Forecast } from '@/lib/weather';
import { thermalAt, withThermals } from '@/lib/thermals';
import { elevationAt } from '@/map/elevation';
import type { MapMarker, Property, Selection } from '@/types/models';
import { boundsOf } from '@/lib/geo';
import { DEFAULT_CENTER } from '@/map/MapView';
import { isHuntingSpot } from '@/lib/featureTypes';
import type { MutableRefObject } from 'react';

type Hub = ReturnType<typeof useHubData>;

// How far ahead the Best sits card looks.
const BEST_SIT_DAYS = 3;

export interface BestSit {
  sit: Sit;
  score: number;
  label: string;
  // Stands with a good wind then.
  good: string[];
  wind: string;
}

export interface StandPicksInput {
  hub: Hub;
  forecastState: ReturnType<typeof useForecast>[0];
  forecastProperty: Property | null;
  forecastPropertyId: string | null;
  forecastTime: number | null;
  forecastSitId: string | null;
  forecastOpen: boolean;
  sitTimes: Record<string, { start: number; end: number }>;
  elevationTick: number;
  sitRatingCache: MutableRefObject<{ key: string; inputs: unknown[]; value: Record<string, SitSummary> } | null>;
  selection: Selection | null;
  coneGroups: StandRating[];
  cameraSummary: ReturnType<typeof summarizeCameras>;
  now: number;
  // The forecast corrected by the weather station, for the activity score.
  localForecast: Forecast | null;
}

// The Hunt Forecast's stand picks: each stand rated through the picked sit
// (with thermals), scent cones to draw, deer activity and the sidebar one-liner.
export function standPicks(input: StandPicksInput) {
  const { hub, forecastState, forecastProperty, forecastPropertyId, forecastTime, forecastSitId, forecastOpen, sitTimes, elevationTick, sitRatingCache, selection, coneGroups, cameraSummary, now, localForecast } = input;
  // Stand picks for the chosen sit (or now), from each stand's good winds.
  const forecast = forecastState.status === 'ready' ? forecastState.forecast : null;
  const isStand = (m: MapMarker) => isHuntingSpot(m.type, hub.settings.customPinTypes);
  // Areas deer bed or hide in (per area type in Settings); scent into them is bad.
  const sensitiveAreas = hub.areas.filter((a) => areaTypeInfo(a.type, hub.settings).scentSensitive);
  const forecastStands = hub.markers.filter((m) => isStand(m) && (!forecastProperty || m.propertyId === forecastProperty.id));
  // Blended, not snapped to the hour, so cones glide as the sit slider moves.
  const ratingHour = forecast ? weatherAt(forecast, forecastTime ?? now) : null;
  // Thermals at the picked time: which way they run and how much they lead the wind.
  // On flat open ground, for the Thermals card; each stand gets its own from its slope.
  const thermal = forecast ? thermalAt(forecast, forecastTime ?? now) : null;
  const thermalInto = (path: [number, number][]) =>
    sensitiveAreas.filter((a) => booleanIntersects({ type: 'LineString', coordinates: path }, a.geometry)).map((a) => a.name);
  // elevationTick: re-rate once lidar elevation around the stands arrives.
  void elevationTick;
  const rateWithThermals = (stands: typeof forecastStands) =>
    ratingHour ? withThermals(rateStands(stands, ratingHour, sensitiveAreas), forecast, forecastTime ?? now, elevationAt, thermalInto) : [];
  // A morning or evening sit is rated through the whole sit, every 15 minutes;
  // the slider only moves the cones and thermal paths. A single hour picked
  // from the strip is rated at that hour.
  const forecastSits = (forecast ? sitsFor(forecast, now) : []).map((s) => {
    const times = sitTimes[s.id];
    return times ? { ...s, ...times, peak: Math.min(times.end, Math.max(times.start, s.peak)) } : s;
  });
  const pickedSit = forecastSits.find((s) => s.id === forecastSitId);
  const sitRatings = (() => {
    if (!forecast || !pickedSit || !forecastOpen) return null;
    const key = `${pickedSit.id}|${Math.floor(pickedSit.start / 300_000)}|${Math.floor(pickedSit.end / 300_000)}|${elevationTick}|${forecastPropertyId}`;
    const inputs = [forecast, hub.markers, hub.areas, hub.settings];
    const cached = sitRatingCache.current;
    if (cached && cached.key === key && cached.inputs.every((x, i) => x === inputs[i])) return cached.value;
    const value = rateThroughSit(forecastStands, forecast, pickedSit, sensitiveAreas, elevationAt, thermalInto);
    sitRatingCache.current = { key, inputs, value };
    return value;
  })();
  const ratedStands = sortRated(
    rateWithThermals(forecastStands).map((r) => {
      const sit = sitRatings?.[r.stand.id];
      return sit ? { ...r, rating: sit.rating, sit } : r;
    }),
  );
  const standRatings: Record<string, StandRating> | null =
    forecastOpen && ratingHour ? Object.fromEntries(ratedStands.map((r) => [r.stand.id, r.rating])) : null;
  // Scent cones: the stand you clicked, plus any rating groups switched on in the forecast.
  const selectedStand = selection?.kind === 'marker' ? hub.markers.find((m) => m.id === selection.id && isStand(m)) : undefined;
  const coneStands = [
    ...(forecastOpen ? ratedStands.filter((r) => coneGroups.includes(r.rating)) : []),
    ...(selectedStand && ratingHour ? rateWithThermals([selectedStand]) : []),
  ].filter((r, i, all) => all.findIndex((o) => o.stand.id === r.stand.id) === i);

  // Deer activity for each morning and evening sit, and how huntable each stand is in the picked one.
  const activity: Record<string, WindowScore> = {};
  if (forecast && forecastOpen) {
    const reports = hub.reports.filter((r) => !forecastPropertyId || r.propertyId === forecastPropertyId);
    const input = { forecast, local: localForecast, sits: forecastSits, cameras: cameraSummary, reports, rutPeak: hub.settings.rutPeak ?? DEFAULT_RUT_PEAK, now, useLocal: FORECAST_USES_LOCAL_DATA };
    for (const sit of forecastSits) if (sit.id !== 'now') activity[sit.id] = scoreWindow(input, sit);
  }
  const opportunities: Record<string, Opportunity> = {};
  if (forecast && pickedSit && activity[pickedSit.id]) {
    for (const r of ratedStands) opportunities[r.stand.id] = standOpportunity(activity[pickedSit.id], r, forecast, pickedSit);
  }

  // The best sits coming up, for the top of the forecast: the highest deer
  // activity in the next few days, with the stands whose good winds fit then
  // (wind only, at the sit's peak; picking one rates it fully).
  const bestSits: BestSit[] = [];
  if (forecast && forecastOpen) {
    const upcoming = forecastSits.filter((s) => s.id !== 'now' && activity[s.id] && s.start < now + BEST_SIT_DAYS * 86_400_000);
    for (const sit of upcoming) {
      const good = rateStands(forecastStands, weatherAt(forecast, sit.peak), sensitiveAreas)
        .filter((r) => r.rating === 'good')
        .map((r) => r.stand.name);
      const hour = hourAt(forecast, sit.peak);
      bestSits.push({ sit, score: activity[sit.id].score, label: activity[sit.id].label, good, wind: `${compassPointOf(hour.windFromDeg)} ${Math.round(hour.windMph)} mph` });
    }
    // With stands, a sit no stand works for drops down the list.
    const hasStands = forecastStands.length > 0;
    bestSits.sort((a, b) => (hasStands ? Number(b.good.length > 0) - Number(a.good.length > 0) : 0) || b.score - a.score);
    bestSits.splice(3);
  }

  let forecastTeaser = 'Wind and stand picks';
  if (forecastState.status === 'loading') forecastTeaser = 'Getting the wind…';
  if (forecast) {
    const nowHour = hourAt(forecast, now);
    const wind = `${compassPointOf(nowHour.windFromDeg)} ${Math.round(nowHour.windMph)} mph now`;
    const allStands = hub.markers.filter(isStand);
    const good = rateStands(allStands, nowHour, sensitiveAreas).filter((r) => r.rating === 'good').length;
    forecastTeaser = allStands.length === 0 ? wind : `${wind} · ${good} good stand${good === 1 ? '' : 's'}`;
  }
  return { forecast, ratingHour, thermal, forecastSits, ratedStands, standRatings, coneStands, activity, opportunities, forecastTeaser, bestSits };
}

export function forecastLocation(property: Property | null, properties: Property[], markers: MapMarker[]): [number, number] {
  const target = property ?? properties[0];
  if (target) {
    const [w, s, e, n] = boundsOf(target.boundary);
    return [(w + e) / 2, (s + n) / 2];
  }
  if (markers.length > 0) {
    return [markers.reduce((t, m) => t + m.lng, 0) / markers.length, markers.reduce((t, m) => t + m.lat, 0) / markers.length];
  }
  return DEFAULT_CENTER;
}
