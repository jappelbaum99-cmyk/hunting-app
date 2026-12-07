
import { parsePlaceValue, placeValue } from '@/lib/photoPlaces';
import type { CameraPhoto, PhotoPlace } from '@/types/models';

export function PlaceSelect({ place, choices, onChange }: { place: PhotoPlace; choices: { place: PhotoPlace; label: string }[]; onChange(place: PhotoPlace): void }) {
  const value = placeValue(place);
  const known = choices.some((c) => placeValue(c.place) === value);
  return (
    <select className="place-select" value={value} onChange={(e) => onChange(parsePlaceValue(e.target.value))}>
      {!known && <option value={value}>(a place that was removed)</option>}
      {choices.map((c) => (
        <option key={placeValue(c.place)} value={placeValue(c.place)}>
          {c.label}
        </option>
      ))}
    </select>
  );
}

// Where a photo was taken, with a way to set the same for the rest of its import.
export function PlacePicker(props: {
  photo: CameraPhoto;
  place: PhotoPlace;
  choices: { place: PhotoPlace; label: string }[];
  others: CameraPhoto[];
  onChange(photos: CameraPhoto[], place: PhotoPlace): void;
}) {
  return (
    <div className="photo-place">
      <span className="hint">Where it was taken</span>
      <PlaceSelect place={props.place} choices={props.choices} onChange={(place) => props.onChange([props.photo], place)} />
      {props.others.length > 0 && (
        <button className="link-button" onClick={() => props.onChange(props.others, props.place)}>
          Same for the other {props.others.length} from this import
        </button>
      )}
    </div>
  );
}
