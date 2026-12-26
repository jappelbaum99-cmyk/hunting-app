import { useEffect, useRef, useState } from 'react';

import type { CampPlot } from '@/lib/actionBoard';
import { MAX_CAMP_MAP_CHARS } from '@/lib/campMap';
import { campUserId, publishBoard, publishHandled, publishMap, publishPinTypes, publishPlots, publishWeather, sendStand, type CampInfo, type Handled, watchCampInfo, watchHunts, watchNotes, watchPins, watchStands, watchTracks, type CampStand } from '@/lib/camp';
import { campWeatherToSend, unpackCampWeather, type StationHour, type StationInfo, type StationNow } from '@/lib/station';
import type { CampLink, CustomPinType, FieldNote, FieldPin, FieldTrack, HuntReport } from '@/types/models';

// Wait for edits to settle before publishing stands.
const PUBLISH_DELAY_MS = 1500;

// The hub's side of camp sync: hunts and pins from phones come in through
// onIncoming, and (on a partner's hub) the stand list goes out.
export function useHubCamp(
  camp: CampLink | null,
  stands: CampStand[],
  onIncoming: (incoming: { reports: HuntReport[]; pins: FieldPin[]; tracks: FieldTrack[]; notes: FieldNote[] }) => void,
  pinTypes: CustomPinType[] = [],
  // Phone pins, walks and notes this hub has taken in or dismissed.
  handled: Handled = {},
  // The food plots phones can log work on.
  plots: CampPlot[] = [],
  // The camp map for the phones (packed text), or null to leave it alone.
  mapText: string | null = null,
  // The Action Board for the phones (packed text), or null to leave it alone.
  boardText: string | null = null,
  // This hub's weather station, if it's connected to one.
  station: { info: StationInfo | null | undefined; now: StationNow | null; hours: StationHour[] } | null = null,
): { error: string | null; manager: boolean; uid: string | null; info: CampInfo | null } {
  const [error, setError] = useState<string | null>(null);
  const [published, setPublished] = useState<Map<string, CampStand> | null>(null);
  const [info, setInfo] = useState<CampInfo | null>(null);
  const [uid, setUid] = useState<string | null>(null);
  const incoming = useRef(onIncoming);
  incoming.current = onIncoming;
  const inFlight = useRef(new Set<string>());
  // A partner runs the camp: the hub that started it, or one that was approved.
  const manager = !!camp && (!!camp.isOwner || (uid !== null && info !== null && (info.ownerUid === uid || info.partners.includes(uid))));

  useEffect(() => {
    if (!camp) {
      setInfo(null);
      return;
    }
    void campUserId().then(setUid, () => undefined);
    return watchCampInfo(camp, setInfo, setError);
  }, [camp?.code]);

  useEffect(() => {
    if (!camp) return;
    const ok = () => setError(null);
    const stops = [
      watchHunts(camp, (reports) => (ok(), incoming.current({ reports, pins: [], tracks: [], notes: [] })), setError),
      watchPins(camp, (pins) => (ok(), incoming.current({ reports: [], pins, tracks: [], notes: [] })), setError),
      watchTracks(camp, (tracks) => (ok(), incoming.current({ reports: [], pins: [], tracks, notes: [] })), setError),
      watchNotes(camp, (notes) => (ok(), incoming.current({ reports: [], pins: [], tracks: [], notes })), setError),
    ];
    if (manager) stops.push(watchStands(camp, (list) => setPublished(new Map(list.map((s) => [s.id, s]))), setError));
    return () => {
      stops.forEach((stop) => stop());
      setPublished(null);
    };
  }, [camp?.code, manager]);

  // Publishes stands that are new or changed, and marks removed ones deleted.
  const key = stands.map((s) => `${s.id}@${s.updatedAt}@${s.place ?? ''}`).join(',');
  useEffect(() => {
    if (!manager || !camp || !published) return;
    const timer = setTimeout(() => {
      const changes = standsToPublish(stands, published, !!camp.sharing, new Date().toISOString());
      for (const stand of changes) {
        const tag = `${stand.id}@${stand.updatedAt}@${stand.deletedAt ?? ''}@${stand.place ?? ''}`;
        if (inFlight.current.has(tag)) continue;
        inFlight.current.add(tag);
        sendStand(camp, stand)
          .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
          .finally(() => inFlight.current.delete(tag));
      }
    }, PUBLISH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [camp?.code, manager, published, key]);

  // Custom pin types, so phones can drop them too.
  const typesKey = JSON.stringify(pinTypes);
  useEffect(() => {
    if (!manager || !camp) return;
    const timer = setTimeout(() => {
      publishPinTypes(camp, JSON.parse(typesKey) as CustomPinType[]).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, PUBLISH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [camp?.code, manager, typesKey]);

  // Tell phones which of their pins and walks are done with, so they can clear them.
  const handledKey = JSON.stringify(handled);
  useEffect(() => {
    if (!manager || !camp) return;
    const timer = setTimeout(() => {
      publishHandled(camp, JSON.parse(handledKey) as Handled).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, PUBLISH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [camp?.code, manager, handledKey]);

  // The food plots, for the phones' Notes tab.
  const plotsKey = JSON.stringify(plots);
  useEffect(() => {
    if (!manager || !camp) return;
    const timer = setTimeout(() => {
      publishPlots(camp, JSON.parse(plotsKey) as CampPlot[]).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, PUBLISH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [camp?.code, manager, plotsKey]);

  // The map the phones draw. Sent when this hub's map changes and the camp's
  // copy differs, so an idle hub writes nothing, and two partners with
  // different maps don't keep overwriting each other.
  const campMap = info?.map ?? null;
  const lastMap = useRef<string | null>(null);
  useEffect(() => {
    if (!manager || !camp || !info || !mapText || mapText === campMap || mapText === lastMap.current) return;
    const timer = setTimeout(() => {
      if (mapText.length > MAX_CAMP_MAP_CHARS) {
        setError('The map is too big to send to phones. Simplify a very detailed boundary or trail.');
        return;
      }
      lastMap.current = mapText;
      publishMap(camp, mapText).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, PUBLISH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [camp?.code, manager, info !== null, mapText, campMap]);

  // The board the phones show, sent the same way: only when it changed here and
  // the camp's copy differs.
  const campBoard = info?.board ?? null;
  const lastBoard = useRef<string | null>(null);
  useEffect(() => {
    if (!manager || !camp || !info || boardText === null || boardText === campBoard || boardText === lastBoard.current) return;
    const timer = setTimeout(() => {
      lastBoard.current = boardText;
      publishBoard(camp, boardText).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, PUBLISH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [camp?.code, manager, info !== null, boardText, campBoard]);

  // The station's reading, at most every 15 minutes between all the partners' hubs.
  const campWeather = info?.weather ?? null;
  const lastReading = useRef(0);
  useEffect(() => {
    if (!manager || !camp || !info || !station?.now) return;
    const next = campWeatherToSend(station.info, station.now, station.hours, unpackCampWeather(campWeather), Date.now());
    if (!next || next.now.time === lastReading.current) return;
    const timer = setTimeout(() => {
      lastReading.current = next.now.time;
      publishWeather(camp, JSON.stringify(next)).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, PUBLISH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [camp?.code, manager, info !== null, station?.now, station?.hours, campWeather]);

  return { error, manager, uid, info };
}

// The stands to send to the camp, given what the hub has and what the camp
// holds (`published`). `sharing`: partner hubs share the camp.
export function standsToPublish(stands: CampStand[], published: Map<string, CampStand>, sharing: boolean, now: string): CampStand[] {
  const wanted = new Map(stands.map((s) => [s.id, s]));
  const out = new Map<string, CampStand>();
  for (const s of stands) {
    const pub = published.get(s.id);
    // New, or changed since it was published. With partners, another hub may
    // have published a newer version than this one has heard about.
    if (!pub || s.updatedAt > pub.updatedAt || (s.updatedAt === pub.updatedAt && ((pub.place ?? null) !== (s.place ?? null) || (pub.deletedAt ?? null) !== (s.deletedAt ?? null)))) {
      out.set(s.id, s);
    }
    // The hub has it but the camp holds it as deleted (or, with no partners,
    // holds it differently) under a newer time, as when it was cleared while
    // briefly missing from the list: sent again, stamped now so it wins.
    if (pub && !s.deletedAt && s.updatedAt <= pub.updatedAt) {
      const differs = pub.name !== s.name || pub.lat !== s.lat || pub.lng !== s.lng || pub.goodWinds.join() !== s.goodWinds.join();
      if (pub.deletedAt || (!sharing && differs)) out.set(s.id, { ...s, updatedAt: now });
    }
  }
  // A stand this hub hasn't got could just be a partner's new one, so only a lone hub clears them.
  if (!sharing) {
    for (const p of published.values()) if (!p.deletedAt && !wanted.has(p.id)) out.set(p.id, { ...p, deletedAt: now, updatedAt: now });
  }
  return [...out.values()];
}
