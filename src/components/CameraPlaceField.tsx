import { useState } from 'react';

import { cameraPlace, parsePlaceValue, placeAt, placeChoices, placeLabel, placeOf, placeValue, samePlace, type Places } from '@/lib/photoPlaces';
import type { CameraPhoto, MapMarker } from '@/types/models';

// On a trail camera's card: the section or area its photos are filed under.
// Normally where the pin sits; pick another when the camera watches a plot or
// section its pin sits just outside of. Photos already filed under the old spot
// move with it (their files move from Trail Cameras' "Move photos into their folders").
export function CameraPlaceField(props: {
  camera: MapMarker;
  places: Places;
  // This camera's photos.
  photos: CameraPhoto[];
  onSaveCamera(camera: MapMarker): void;
  onSavePhotos(photos: CameraPhoto[]): void;
}) {
  const { camera, places } = props;
  const [moved, setMoved] = useState<number | null>(null);
  const auto = placeAt(places, [camera.lng, camera.lat]);
  const current = cameraPlace(places, camera);
  const choices = placeChoices(places);
  const chosen = camera.photoPlace ? placeValue(current) : '';

  const change = (value: string) => {
    const picked = value ? parsePlaceValue(value) : null;
    const next = picked ?? auto;
    // Photos filed where the camera was (by hand or by its pin) go with it.
    const refile = samePlace(current, next) ? [] : props.photos.filter((p) => samePlace(placeOf(p, places, [camera]), current));
    props.onSaveCamera({ ...camera, photoPlace: picked });
    if (refile.length) props.onSavePhotos(refile.map((p) => ({ ...p, place: next })));
    setMoved(refile.length);
  };

  return (
    <section className="camera-place-field">
      <h3>Photo location</h3>
      <select value={chosen} onChange={(e) => change(e.target.value)} aria-label="Photo location">
        <option value="">Where the pin is: {placeLabel(places, auto)}</option>
        {choices.map((c) => (
          <option key={placeValue(c.place)} value={placeValue(c.place)}>
            {c.label}
          </option>
        ))}
      </select>
      {(camera.locations ?? []).length > 0 && (
        <div className="camera-moves">
          <span className="muted">Where it was before (its photos from then stay there):</span>
          <ul>
            {[...(camera.locations ?? [])].reverse().map((l) => (
              <li key={l.until}>
                Until {new Date(l.until).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}: {placeLabel(places, cameraPlace(places, { lat: l.lat, lng: l.lng, photoPlace: l.photoPlace }))}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="hint">
        {moved
          ? `${moved} photo${moved === 1 ? '' : 's'} now filed here. Open Trail Cameras to move the files into the new folder.`
          : "Its photos are filed under this section or area. Pick the one the camera watches if the pin sits just outside it."}
      </p>
    </section>
  );
}
