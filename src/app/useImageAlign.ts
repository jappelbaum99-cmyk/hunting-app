import { useState } from 'react';

import { completePoints, type AlignDraft } from '@/components/AlignPanel';
import { useHubData } from '@/data/HubDataProvider';
import { imageFileName, readImageSize, saveImage } from '@/data/images';
import { pointsToPolygon } from '@/lib/geo';
import { overlayCorners } from '@/lib/georef';
import { type MapViewHandle, type OverlayView } from '@/map/MapView';
import type { AreaGeometry, MapImageOverlay, Selection } from '@/types/models';
import { type Mode } from '@/app/mode';
import type { Dispatch, RefObject, SetStateAction } from 'react';

// The align panel's width (--detail-width under .has-align in styles.css) plus its gaps.
const ALIGN_PANEL_INSET = 520 + 24;
const DEFAULT_OVERLAY_OPACITY = 0.6;

export function cornersPolygon(corners: OverlayView['corners']): AreaGeometry {
  return pointsToPolygon(corners);
}

export interface UseImageAlignInput {
  setSelection: Dispatch<SetStateAction<Selection | null>>;
  setMode: Dispatch<SetStateAction<Mode>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  imageUrls: Record<string, string>;
  mapRef: RefObject<MapViewHandle | null>;
  hub: ReturnType<typeof useHubData>;
}

// Lining up a map image (a parcel map screenshot) on the map: a new one from a
// picked file, or one already saved; Save writes the image and its control points.
export function useImageAlign(input: UseImageAlignInput) {
  const { setSelection, setMode, setNotice, imageUrls, mapRef, hub } = input;
  const [alignDraft, setAlignDraft] = useState<AlignDraft | null>(null);
  // The picked file for a new map image; it's only written to disk on Save.
  const [alignFile, setAlignFile] = useState<File | null>(null);
  const [savingAlign, setSavingAlign] = useState(false);

  const startAlignNew = async (file: File) => {
    const url = URL.createObjectURL(file);
    try {
      const { width, height } = await readImageSize(url);
      setSelection(null);
      setAlignFile(file);
      setAlignDraft({
        overlayId: crypto.randomUUID(),
        isNew: true,
        name: file.name.replace(/\.[^.]+$/, ''),
        url,
        width,
        height,
        points: [],
        opacity: DEFAULT_OVERLAY_OPACITY,
      });
      setMode({ kind: 'align' });
    } catch (error) {
      URL.revokeObjectURL(url);
      setNotice(error instanceof Error ? error.message : String(error));
    }
  };

  const startRealign = (overlay: MapImageOverlay) => {
    const url = imageUrls[overlay.fileName];
    if (!url) {
      setNotice('That map image is still loading. Try again in a moment.');
      return;
    }
    setSelection(null);
    setAlignFile(null);
    setAlignDraft({
      overlayId: overlay.id,
      isNew: false,
      name: overlay.name,
      url,
      width: overlay.imageWidth,
      height: overlay.imageHeight,
      points: overlay.controlPoints,
      opacity: overlay.opacity,
    });
    setMode({ kind: 'align' });
    const corners = overlayCorners(overlay.controlPoints, overlay.imageWidth, overlay.imageHeight);
    if (corners) mapRef.current?.fitTo(cornersPolygon(corners), ALIGN_PANEL_INSET);
  };

  const endAlign = () => {
    if (alignDraft?.isNew) URL.revokeObjectURL(alignDraft.url);
    setAlignDraft(null);
    setAlignFile(null);
    setMode({ kind: 'browse' });
  };

  const saveAlign = async () => {
    if (!alignDraft) return;
    const controlPoints = completePoints(alignDraft.points);
    if (controlPoints.length < 2) return;
    setSavingAlign(true);
    try {
      const existing = hub.overlays.find((o) => o.id === alignDraft.overlayId);
      let fileName = existing?.fileName;
      if (!fileName) {
        if (!alignFile) throw new Error('The image file is missing.');
        fileName = imageFileName(alignDraft.overlayId, alignFile.name);
        await saveImage(fileName, alignFile);
      }
      const at = new Date().toISOString();
      hub.saveOverlay({
        id: alignDraft.overlayId,
        createdAt: existing?.createdAt ?? at,
        updatedAt: at,
        deletedAt: null,
        name: alignDraft.name.trim() || 'Map image',
        fileName,
        imageWidth: alignDraft.width,
        imageHeight: alignDraft.height,
        controlPoints,
        opacity: alignDraft.opacity,
        visible: true,
      });
      endAlign();
      setSelection({ kind: 'overlay', id: alignDraft.overlayId });
    } catch (error) {
      setNotice(`Could not save the map image: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setSavingAlign(false);
    }
  };


  return { alignDraft, setAlignDraft, startAlignNew, savingAlign, saveAlign, endAlign, startRealign };
}
