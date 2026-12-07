
import { type StandTestStep } from '@/components/StandTestPanel';
import { newRecordFields, useHubData } from '@/data/HubDataProvider';
import { removeEntry, saveEntry, todayDate } from '@/lib/plotLog';
import { logEntryFor, markDone, skipSeason, undoDone } from '@/lib/schedules';
import { isPlotType, pinTypeInfo } from '@/lib/featureTypes';
import { propertyContaining } from '@/lib/geo';
import { areaTypeInfo } from '@/lib/styles';
import type { ActionItem, MapMarker, Selection } from '@/types/models';
import { nextName } from '@/app/mode';
import type { Dispatch, SetStateAction } from 'react';

// The stand tester in the Hunt Forecast: its step, the spot, the deer's way and the stand tested.
type StandTest = { step: StandTestStep; spot: [number, number] | null; route: [number, number][]; standId: string | null };

export interface CardActionsInput {
  hub: ReturnType<typeof useHubData>;
  setSelection: Dispatch<SetStateAction<Selection | null>>;
  zoomTo: (target: Selection) => void;
  testing: StandTest | null;
  forecastPropertyId: string | null;
  setStandTest: Dispatch<SetStateAction<StandTest | null>>;
}

// Action Board cards: adding work, marking scheduled cards done (which starts the
// schedule's next cycle and logs food plot work) or skipping them, and turning a
// card or a tested spot into a stand.
export function cardActions(input: CardActionsInput) {
  const { hub, setSelection, zoomTo, testing, forecastPropertyId, setStandTest } = input;
  // A To do card on the Action Board, e.g. a soil test's lime and fertilizer.
  const addWorkCard = (text: string, propertyId: string | null) =>
    hub.saveActionItem({ ...newRecordFields(), kind: 'work', text, status: 'planned', lat: null, lng: null, loggedBy: hub.settings.camp?.hunter ?? null, propertyId, source: 'hub', markerId: null });

  // Marking a scheduled card done starts the schedule's next cycle and, on a
  // food plot, logs the work. Taking it back out of Done undoes both.
  const changeCard = (next: ActionItem) => {
    const before = hub.actionItems.find((i) => i.id === next.id);
    const link = next.schedule;
    if (!link || !before || (before.status === 'done') === (next.status === 'done')) return hub.saveActionItem(next);
    const area = link.placeKind === 'area' ? hub.areas.find((a) => a.id === link.placeId) : undefined;
    const section = link.placeKind === 'section' ? hub.sections.find((s) => s.id === link.placeId) : undefined;
    const schedule = (area ?? section)?.schedules?.find((s) => s.id === link.id);
    if (!schedule) return hub.saveActionItem(next);
    const today = todayDate();
    const onPlot = area !== undefined && isPlotType(area.type, areaTypeInfo(area.type, hub.settings).label);
    if (next.status === 'done') {
      hub.saveActionItem({ ...next, schedule: { ...link, lastDoneBefore: schedule.lastDone, handledBefore: schedule.handledSeason ?? null } });
      if (area) hub.saveArea(onPlot ? saveEntry(markDone(area, link.id, today, link.season), logEntryFor(next, schedule, today)) : markDone(area, link.id, today, link.season));
      if (section) hub.saveSection(markDone(section, link.id, today, link.season));
    } else {
      hub.saveActionItem(next);
      if (area) {
        const undone = undoDone(area, link.id, link.lastDoneBefore, link.handledBefore);
        hub.saveArea(onPlot && area.log?.some((e) => e.id === next.id) ? removeEntry(undone, next.id) : undone);
      }
      if (section) hub.saveSection(undoDone(section, link.id, link.lastDoneBefore, link.handledBefore));
    }
  };

  // Removing a scheduled card that isn't done skips that cycle of the schedule.
  const deleteCard = (id: string) => {
    const link = hub.actionItems.find((i) => i.id === id && i.status !== 'done')?.schedule;
    if (link?.placeKind === 'area') {
      const area = hub.areas.find((a) => a.id === link.placeId);
      if (area) hub.saveArea(skipSeason(area, link.id, link.season));
    }
    if (link?.placeKind === 'section') {
      const section = hub.sections.find((s) => s.id === link.placeId);
      if (section) hub.saveSection(skipSeason(section, link.id, link.season));
    }
    hub.deleteActionItem(id);
  };

  // Adds a stand at a card's spot and moves the card to done.
  const makeStandFromCard = (item: ActionItem) => {
    if (item.lng === null || item.lat === null) return;
    const marker: MapMarker = {
      ...newRecordFields(),
      propertyId: propertyContaining(hub.properties, [item.lng, item.lat])?.id ?? item.propertyId,
      type: 'stand',
      name: nextName(pinTypeInfo('stand', hub.settings.customPinTypes).label, hub.markers),
      lng: item.lng,
      lat: item.lat,
      notes: item.text,
      goodWinds: [],
    };
    hub.saveMarker(marker);
    hub.saveActionItem({ ...item, status: 'done', markerId: marker.id });
    setSelection({ kind: 'marker', id: marker.id });
    zoomTo({ kind: 'marker', id: marker.id });
  };

  // Makes the tested spot a stand, with the winds it did well on.
  const makeTestedStand = (goodWinds: MapMarker['goodWinds']) => {
    if (!testing?.spot) return;
    const [lng, lat] = testing.spot;
    const marker: MapMarker = {
      ...newRecordFields(),
      propertyId: propertyContaining(hub.properties, [lng, lat])?.id ?? forecastPropertyId ?? null,
      type: 'stand',
      name: nextName(pinTypeInfo('stand', hub.settings.customPinTypes).label, hub.markers),
      lng,
      lat,
      notes: '',
      goodWinds,
    };
    hub.saveMarker(marker);
    setStandTest(null);
    setSelection({ kind: 'marker', id: marker.id });
  };


  return { makeTestedStand, changeCard, deleteCard, makeStandFromCard, addWorkCard };
}
