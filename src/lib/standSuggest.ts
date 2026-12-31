// Which stand someone is probably in when they start a hunt, from their GPS spot.
import { metersBetween } from '@/lib/trails';

interface Spot {
  lat: number;
  lng: number;
}

export interface NearbyStand<S> {
  stand: S;
  meters: number;
}

// Close enough to say "you're at this stand": about 80 yards, or a bit more
// when the GPS is rough under trees (but never a whole field away).
const AT_STAND_M = 75;
const MOST_M = 150;
// Farther than this a stand isn't worth offering.
const NEARBY_M = 1600;

export function standsByDistance<S extends Spot>(stands: S[], here: Spot): NearbyStand<S>[] {
  return stands.map((stand) => ({ stand, meters: metersBetween([here.lng, here.lat], [stand.lng, stand.lat]) })).sort((a, b) => a.meters - b.meters);
}

export interface StandSuggestion<S> {
  // The stand they're at, or null when none is close enough to say.
  at: NearbyStand<S> | null;
  // Another stand is about as close as the GPS can tell, so it's worth checking.
  unsure: boolean;
  // The closest few within a mile, nearest first.
  nearby: NearbyStand<S>[];
}

export function suggestStand<S extends Spot>(stands: S[], here: Spot & { accuracyM: number }): StandSuggestion<S> {
  const all = standsByDistance(stands, here);
  const reach = Math.min(MOST_M, Math.max(AT_STAND_M, here.accuracyM * 1.5));
  const at = all[0] && all[0].meters <= reach ? all[0] : null;
  const unsure = at !== null && (here.accuracyM > MOST_M || (all[1] !== undefined && all[1].meters - at.meters < here.accuracyM));
  return { at, unsure, nearby: all.filter((s) => s.meters <= NEARBY_M).slice(0, 3) };
}
