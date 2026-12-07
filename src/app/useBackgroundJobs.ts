import { useEffect, useRef } from 'react';

import { useHubData } from '@/data/HubDataProvider';
import { isHuntingSpot } from '@/lib/featureTypes';
import { DEFAULT_DOE_IMAGE_DAYS, doeOnlyToClear, doeOnlyUndated } from '@/lib/photos';
import { todayDate } from '@/lib/plotLog';
import { dueCards, type SchedulePlace } from '@/lib/schedules';
import { loadElevationAround } from '@/map/elevation';

// How far around each stand lidar elevation is loaded for thermal paths, meters.
export const THERMAL_RADIUS_M = 400;

interface BackgroundJobs {
  hub: ReturnType<typeof useHubData>;
  onNotice(text: string): void;
  // The forecast is open or a stand is picked, so thermal paths may be drawn.
  wantThermals: boolean;
  // Lidar elevation around the stands has loaded.
  onElevation(): void;
}

// The hub's jobs that run on their own. Called before App's early returns so
// the hooks always run in the same order.
export function useBackgroundJobs({ hub, onNotice, wantThermals, onElevation }: BackgroundJobs) {
  // Schedules coming due put a To do card on the Action Board.
  useEffect(() => {
    if (!hub.allData) return;
    const places: SchedulePlace[] = [...hub.areas.map((a) => ({ ...a, kind: 'area' as const })), ...hub.sections.map((s) => ({ ...s, kind: 'section' as const }))];
    const cards = dueCards(places, hub.allData.actionItems, hub.settings.scheduleLeadDays, todayDate());
    if (cards.length === 0) return;
    hub.mergeRecords({ actionItems: cards });
    onNotice(`${cards.length} scheduled job${cards.length === 1 ? '' : 's'} added to To do on the Action Board.`);
  }, [hub.allData]);

  // The desktop app needs to know where the photo library is to show its photos.
  useEffect(() => {
    if (hub.settings.photoLibrary) void window.hub?.setPhotoLibrary(hub.settings.photoLibrary).catch(() => undefined);
  }, [hub.settings.photoLibrary]);

  // Lidar elevation around the stands, for thermal paths. Fetched (or read
  // from the saved maps) once per stand spot; the paths redraw when it lands.
  const thermalSpots = hub.loaded && wantThermals
    ? hub.markers.filter((m) => isHuntingSpot(m.type, hub.settings.customPinTypes)).map((m) => [m.lng, m.lat] as [number, number])
    : [];
  const thermalSpotsKey = thermalSpots.map((p) => p.join(',')).join(';');
  useEffect(() => {
    if (thermalSpots.length === 0) return;
    // Already-loaded tiles resolve at once; either way the paths redraw after.
    void loadElevationAround(thermalSpots, THERMAL_RADIUS_M).then(onElevation);
  }, [thermalSpotsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Doe-only photos: image files go to the Recycle Bin a week (or as set) after
  // review; the photo records and their tags stay. Desktop only.
  const photosRef = useRef(hub.photos);
  photosRef.current = hub.photos;
  const doeDays = hub.settings.doeImageDays ?? DEFAULT_DOE_IMAGE_DAYS;
  useEffect(() => {
    if (!window.hub?.trashLibraryPhotos || !hub.loaded || doeDays <= 0) return;
    const run = async () => {
      const undated = doeOnlyUndated(photosRef.current);
      if (undated.length) hub.savePhotos(undated.map((p) => ({ ...p, reviewedAt: new Date().toISOString() })));
      const due = doeOnlyToClear(photosRef.current, doeDays);
      if (!due.length || !window.hub) return;
      const gone = new Set(await window.hub.trashLibraryPhotos(due.map((p) => p.file)).catch(() => [] as string[]));
      const at = new Date().toISOString();
      const cleared = due.filter((p) => gone.has(p.file)).map((p) => ({ ...p, imageCleared: at }));
      if (cleared.length) hub.savePhotos(cleared);
    };
    const first = window.setTimeout(() => void run(), 60_000);
    const every = window.setInterval(() => void run(), 6 * 60 * 60 * 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, [hub.loaded, doeDays]); // eslint-disable-line react-hooks/exhaustive-deps
}
