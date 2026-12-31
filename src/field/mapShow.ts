// What shows on the phone map: each kind's own switch, and quick switches that
// hide a whole group over the top of them, so turning a group back on brings
// back exactly what was showing before.
import type { FieldData, MapGroup, MapLabelKind, MapLineKind } from '@/field/fieldData';

type View = NonNullable<FieldData['mapView']>;

const GROUPS: Record<MapGroup, { labels: MapLabelKind[]; lines: MapLineKind[] }> = {
  pins: { labels: ['stands', 'pins', 'small'], lines: [] },
  land: { labels: ['sections', 'areas'], lines: ['section', 'area'] },
  trails: { labels: ['trails'], lines: ['trail'] },
  names: { labels: ['properties', 'sections', 'areas', 'trails', 'stands', 'pins', 'small'], lines: [] },
};

// The quick switches, each hiding one group or several. The first leaves just the property lines.
export const QUICK_TOGGLES: { label: string; groups: MapGroup[] }[] = [
  { label: 'Everything but property lines', groups: ['pins', 'land', 'trails'] },
  { label: 'All pins', groups: ['pins'] },
  { label: 'Areas and sections', groups: ['land'] },
  { label: 'Trails', groups: ['trails'] },
  { label: 'All names', groups: ['names'] },
];

const isOff = (view: View, group: MapGroup) => !!view.groupsOff?.includes(group);

export const pinsHidden = (view: View) => isOff(view, 'pins');
export const labelHidden = (view: View, kind: MapLabelKind) => (view.groupsOff ?? []).some((g) => GROUPS[g]?.labels.includes(kind));
export const lineHidden = (view: View, kind: MapLineKind) => (view.groupsOff ?? []).some((g) => GROUPS[g]?.lines.includes(kind));

// On while any of its groups shows.
export const quickOn = (view: View, groups: MapGroup[]) => groups.some((g) => !isOff(view, g));

export function toggleQuick(view: View, groups: MapGroup[]): View {
  const others = (view.groupsOff ?? []).filter((g) => !groups.includes(g));
  return { groupsOff: quickOn(view, groups) ? [...others, ...groups] : others };
}

// Turning one thing on inside a hidden group shows just that one: the group is
// let go, and the rest of what it was hiding is switched off one by one.
export function showOne(view: View, one: { pin: string } | { label: MapLabelKind } | { line: MapLineKind }, pinTypes: string[]): View {
  const covers = (g: MapGroup) => ('pin' in one ? g === 'pins' : 'label' in one ? GROUPS[g].labels.includes(one.label) : GROUPS[g].lines.includes(one.line));
  const labelKinds = { ...view.labelKinds };
  const lineKinds = { ...view.lineKinds };
  let hiddenPins = view.hiddenPins ?? [];
  const off = view.groupsOff ?? [];
  // A name needs its pins showing too, so only the names inside "pins" change there.
  for (const g of off.filter(covers)) {
    for (const k of GROUPS[g].labels) if (g !== 'pins') labelKinds[k] = false;
    for (const k of GROUPS[g].lines) lineKinds[k] = false;
    if (g === 'pins' && 'pin' in one) hiddenPins = [...new Set([...hiddenPins, ...pinTypes])];
  }
  if ('pin' in one) hiddenPins = hiddenPins.filter((t) => t !== one.pin);
  if ('label' in one) labelKinds[one.label] = true;
  if ('line' in one) lineKinds[one.line] = true;
  return { groupsOff: off.filter((g) => !covers(g)), labelKinds, lineKinds, hiddenPins };
}
