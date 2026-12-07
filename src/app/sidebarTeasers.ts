import { sampleRuns } from '@/lib/soil';
import { comingUpRows } from '@/components/SchedulesPanel';
import { huntSeason, isLive } from '@/lib/huntStats';
import { suggestCrops } from '@/lib/foodPlots';
import { useHubData } from '@/data/HubDataProvider';
import { allHarvests } from '@/lib/harvests';
import { useHubCamp } from '@/data/useHubCamp';
import type { SchedulePlace } from '@/lib/schedules';
import { isHuntingSpot, isPlotType } from '@/lib/featureTypes';
import { acresOf, formatAcres } from '@/lib/geo';
import { areaTypeInfo } from '@/lib/styles';
import type { ActionItem, MapMarker } from '@/types/models';

type Hub = ReturnType<typeof useHubData>;
type Camp = ReturnType<typeof useHubCamp>;

// The one-liners on the sidebar's cards, and what the camp is waiting on.
export function sidebarTeasers(hub: Hub, camp: Camp) {
  const isStandMarker = (m: MapMarker) => isHuntingSpot(m.type, hub.settings.customPinTypes);
  // The Trail Cameras card's one-liner.
  const toReview = hub.photos.filter((p) => p.status === 'new').length;
  const cameraCount = hub.markers.filter((m) => m.type === 'camera').length;
  const cameraTeaser = hub.photos.length
    ? `${hub.photos.length.toLocaleString()} photos${toReview ? ` · ${toReview.toLocaleString()} to review` : ''}`
    : cameraCount
      ? `${cameraCount} camera${cameraCount === 1 ? '' : 's'} · import photos`
      : 'Sort photos from your cameras';

  // The Summary card's one-liner.
  const totalAcres = hub.properties.reduce((t, p) => t + acresOf(p.boundary), 0);
  const spotCount = hub.markers.filter(isStandMarker).length;
  const summaryTeaser = [
    totalAcres ? formatAcres(totalAcres) : null,
    `${spotCount} hunting spot${spotCount === 1 ? '' : 's'}`,
    `${hub.reports.length} hunt${hub.reports.length === 1 ? '' : 's'}`,
  ]
    .filter(Boolean)
    .join(' · ');

  // Scheduled work and dated plans still ahead, for the Action Board's Coming up list.
  const schedulePlaces: SchedulePlace[] = [...hub.areas.map((a) => ({ ...a, kind: 'area' as const })), ...hub.sections.map((s) => ({ ...s, kind: 'section' as const }))];
  const comingUp = comingUpRows(schedulePlaces, hub.plans, hub.actionItems, hub.settings.scheduleOrder);

  // The Hunt Log card's one-liner: this season's hunts and harvests, and who's in the stand.
  const thisSeason = huntSeason(new Date().toISOString());
  const seasonHunts = hub.reports.filter((r) => !r.harvestOnly && huntSeason(r.start) === thisSeason).length;
  const seasonTaken = allHarvests(hub.reports).filter((x) => huntSeason(x.harvest.time) === thisSeason).length;
  const liveNow = hub.reports.filter((r) => isLive(r)).length;
  const huntTeaser =
    [liveNow ? `${liveNow} in the stand now` : null, `${seasonHunts} hunt${seasonHunts === 1 ? '' : 's'} this season`, seasonTaken ? `${seasonTaken} taken` : null]
      .filter(Boolean)
      .join(' · ');
  // The Action Board card's one-liner.
  const boardCount = (status: ActionItem['status']) => hub.actionItems.filter((i) => i.status === status).length;
  const boardTeaser =
    hub.actionItems.length === boardCount('done') && comingUp.length === 0
      ? 'Ideas, work to do and schedules'
      : [`${boardCount('planned')} to do`, comingUp.length ? `${comingUp.length} coming up` : null, `${boardCount('idea')} idea${boardCount('idea') === 1 ? '' : 's'}`].filter(Boolean).join(' · ');

  // What the camp is waiting on, shown at the top of the sidebar: approving a
  // partner, being approved, or turning on map sharing to get the shared map.
  const campLink = hub.settings.camp ?? null;
  const partnerAsks = Object.values(camp.info?.partnerRequests ?? {});
  const campNudge: { text: string; button: string } | null = !campLink
    ? null
    : camp.manager && partnerAsks.length > 0
      ? { text: `${partnerAsks.join(', ')} ${partnerAsks.length === 1 ? 'wants' : 'want'} to be a partner in ${campLink.name}.`, button: 'Approve in Settings' }
      : camp.manager && !campLink.sharing
        ? { text: `You're a partner in ${campLink.name}. Turn on map sharing to get the shared property lines, sections and plans.`, button: 'Turn on map sharing' }
        : !camp.manager && camp.uid !== null && !!camp.info?.partnerRequests[camp.uid]
          ? { text: `Waiting for a partner in ${campLink.name} to approve this PC. Then the shared map comes in.`, button: 'Camp settings' }
          : !camp.manager && camp.info !== null && !campLink.isOwner
            ? { text: `To get ${campLink.name}'s shared map, ask to be a partner.`, button: 'Ask in Settings' }
            : null;
  return { cameraTeaser, summaryTeaser, schedulePlaces, comingUp, huntTeaser, boardTeaser, campNudge };
}

// The Soil Tests and Food Plots cards' one-liners, and the food plots.
export function landTeasers(hub: Hub, landOpen: boolean) {
  // The Soil Tests card's one-liner.
  const soilRuns = sampleRuns(hub.markers, hub.areas);
  const soilWaiting = soilRuns.filter((r) => !r.test).length;
  const soilDone = hub.areas.reduce((n, a) => n + (a.soilTests ?? []).filter((t) => !t.deletedAt).length, 0);
  // Food plots, for the Food Plots window, and what's in its planting window now.
  const foodPlots = hub.areas.filter((a) => isPlotType(a.type, areaTypeInfo(a.type, hub.settings).label));
  const plantNow = landOpen ? foodPlots.filter((p) => suggestCrops(p, p.sun ?? null).some((s) => s.timing === 'now' && s.score < 35)).length : 0;
  const foodPlotTeaser =
    foodPlots.length === 0
      ? 'What to plant, rotation, soil trends, browse cages'
      : `${foodPlots.length} plot${foodPlots.length === 1 ? '' : 's'}${plantNow ? ` · ${plantNow} with something to plant now` : ' · what to plant and when'}`;
  const soilTeaser =
    soilWaiting + soilDone === 0 ? 'Start one on the phone, or add results' : [soilWaiting ? `${soilWaiting} waiting for results` : null, soilDone ? `${soilDone} with results` : null].filter(Boolean).join(' · ');
  return { foodPlots, foodPlotTeaser, soilTeaser, soilWaiting, soilDone };
}
