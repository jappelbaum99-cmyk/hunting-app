// Food plot planning: what to plant, rotation, soil over time and browse cages.
//
// The crop numbers are the usual Missouri food plot rules of thumb, as in the
// University of Missouri Extension and Missouri Department of Conservation food
// plot guides: when to plant, the soil pH each crop wants, broadcast seeding
// rates (drilling takes less), how much shade it takes and the nitrogen it
// needs. They're guides, not a lab's recommendation: a soil test with the crop
// named on it beats them. Everything works offline.
import { acresOf } from '@/lib/geo';
import { plotEntries } from '@/lib/plotLog';
import { soilTests } from '@/lib/soil';
import type { BrowseCage, CageCheck, MapArea, PlotEntry, SoilTest } from '@/types/models';

export type CropGroup = 'legume' | 'brassica' | 'cereal' | 'warm_legume' | 'other';
export type Sun = 'full' | 'partial' | 'shade';

export interface Crop {
  id: string;
  name: string;
  group: CropGroup;
  // Perennials last years (clover, alfalfa, chicory); annuals one season.
  perennial: boolean;
  // Planting windows as [month, day] to [month, day], spring and/or fall.
  windows: { from: [number, number]; to: [number, number]; label: string }[];
  // Soil pH: below `min` it struggles; `ideal` and up is where it does best.
  phMin: number;
  phIdeal: number;
  // Broadcast seeding, pounds per acre (alone).
  rate: number;
  // Nitrogen to apply, pounds per acre (legumes make their own).
  nitrogen: number;
  // How much shade it takes: 'full' needs full sun, 'partial' takes part shade.
  sunNeed: Sun;
  // Small plots get eaten to the ground before these grow (beans and peas).
  needsBigPlot: boolean;
  why: string;
  // Words in a planting's name that mean this crop, for reading the plot log.
  words: string[];
}

export const CROPS: Crop[] = [
  {
    id: 'white_clover',
    name: 'White (ladino) clover',
    group: 'legume',
    perennial: true,
    windows: [
      { from: [2, 15], to: [4, 15], label: 'Feb 15 – Apr 15 (frost seed in Feb–Mar)' },
      { from: [8, 15], to: [9, 30], label: 'Aug 15 – Sep 30' },
    ],
    phMin: 6.0,
    phIdeal: 6.5,
    rate: 8,
    nitrogen: 0,
    sunNeed: 'partial',
    needsBigPlot: false,
    why: 'High protein all year and lasts 3 to 5 years; takes some shade and heavy grazing.',
    words: ['white clover', 'ladino', 'durana', 'clover'],
  },
  {
    id: 'red_clover',
    name: 'Red clover',
    group: 'legume',
    perennial: true,
    windows: [
      { from: [2, 15], to: [4, 15], label: 'Feb 15 – Apr 15 (frost seed in Feb–Mar)' },
      { from: [8, 15], to: [9, 30], label: 'Aug 15 – Sep 30' },
    ],
    phMin: 6.0,
    phIdeal: 6.5,
    rate: 12,
    nitrogen: 0,
    sunNeed: 'partial',
    needsBigPlot: false,
    why: 'Fast, tall and drought hardy; lasts 2 to 3 years. Good mixed with white clover.',
    words: ['red clover', 'medium red'],
  },
  {
    id: 'crimson_clover',
    name: 'Crimson clover',
    group: 'legume',
    perennial: false,
    windows: [{ from: [8, 15], to: [9, 30], label: 'Aug 15 – Sep 30' }],
    phMin: 5.8,
    phIdeal: 6.2,
    rate: 20,
    nitrogen: 0,
    sunNeed: 'partial',
    needsBigPlot: false,
    why: 'Fall and spring forage for one season; good in a mix with cereal rye or wheat.',
    words: ['crimson'],
  },
  {
    id: 'alfalfa',
    name: 'Alfalfa',
    group: 'legume',
    perennial: true,
    windows: [
      { from: [3, 15], to: [4, 15], label: 'Mar 15 – Apr 15' },
      { from: [8, 15], to: [9, 15], label: 'Aug 15 – Sep 15' },
    ],
    phMin: 6.5,
    phIdeal: 6.8,
    rate: 18,
    nitrogen: 0,
    sunNeed: 'full',
    needsBigPlot: false,
    why: 'Top protein, deep rooted; needs well drained ground, full sun and sweet soil.',
    words: ['alfalfa'],
  },
  {
    id: 'chicory',
    name: 'Chicory',
    group: 'other',
    perennial: true,
    windows: [
      { from: [3, 1], to: [4, 30], label: 'Mar 1 – Apr 30' },
      { from: [8, 15], to: [9, 15], label: 'Aug 15 – Sep 15' },
    ],
    phMin: 5.8,
    phIdeal: 6.5,
    rate: 5,
    nitrogen: 30,
    sunNeed: 'partial',
    needsBigPlot: false,
    why: 'Deep taproot holds up in summer drought; usually mixed with clover (2 to 3 lb/acre).',
    words: ['chicory'],
  },
  {
    id: 'brassicas',
    name: 'Brassicas (turnips, radishes, rape)',
    group: 'brassica',
    perennial: false,
    windows: [{ from: [8, 1], to: [9, 1], label: 'Aug 1 – Sep 1' }],
    phMin: 5.8,
    phIdeal: 6.3,
    rate: 8,
    nitrogen: 60,
    sunNeed: 'full',
    needsBigPlot: false,
    why: 'Late fall and winter food; deer hit the bulbs and leaves after frost.',
    words: ['brassica', 'turnip', 'radish', 'rape', 'kale', 'purple top', 'daikon', 'forage collard'],
  },
  {
    id: 'cereal_rye',
    name: 'Cereal (winter) rye',
    group: 'cereal',
    perennial: false,
    windows: [{ from: [9, 1], to: [10, 31], label: 'Sep 1 – Oct 31' }],
    phMin: 5.0,
    phIdeal: 5.8,
    rate: 110,
    nitrogen: 40,
    sunNeed: 'partial',
    needsBigPlot: false,
    why: 'The toughest fall green: grows in poor, acid soil and cold. Not ryegrass.',
    words: ['cereal rye', 'winter rye', 'elbon', 'rye grain', ' rye'],
  },
  {
    id: 'wheat',
    name: 'Winter wheat',
    group: 'cereal',
    perennial: false,
    windows: [{ from: [9, 1], to: [10, 15], label: 'Sep 1 – Oct 15' }],
    phMin: 5.5,
    phIdeal: 6.0,
    rate: 110,
    nitrogen: 40,
    sunNeed: 'partial',
    needsBigPlot: false,
    why: 'Cheap, very attractive fall and spring green; mixes well with clover.',
    words: ['wheat'],
  },
  {
    id: 'oats',
    name: 'Oats',
    group: 'cereal',
    perennial: false,
    windows: [{ from: [8, 25], to: [9, 30], label: 'Aug 25 – Sep 30' }],
    phMin: 5.5,
    phIdeal: 6.0,
    rate: 100,
    nitrogen: 40,
    sunNeed: 'partial',
    needsBigPlot: false,
    why: 'Deer favor them early in the season; most die back in a hard freeze.',
    words: ['oat'],
  },
  {
    id: 'winter_peas',
    name: 'Austrian winter peas',
    group: 'legume',
    perennial: false,
    windows: [{ from: [9, 1], to: [10, 15], label: 'Sep 1 – Oct 15' }],
    phMin: 6.0,
    phIdeal: 6.5,
    rate: 50,
    nitrogen: 0,
    sunNeed: 'partial',
    needsBigPlot: true,
    why: 'Candy to deer in fall; plant with a cereal so they last past the first weeks.',
    words: ['winter pea', 'austrian'],
  },
  {
    id: 'soybeans',
    name: 'Soybeans',
    group: 'warm_legume',
    perennial: false,
    windows: [{ from: [5, 1], to: [6, 30], label: 'May 1 – Jun 30' }],
    phMin: 6.0,
    phIdeal: 6.5,
    rate: 70,
    nitrogen: 0,
    sunNeed: 'full',
    needsBigPlot: true,
    why: 'Summer forage and fall/winter beans; small plots get eaten to the ground.',
    words: ['soybean', 'soy bean', 'beans'],
  },
  {
    id: 'cowpeas',
    name: 'Cowpeas / iron-clay peas',
    group: 'warm_legume',
    perennial: false,
    windows: [{ from: [5, 1], to: [7, 15], label: 'May 1 – Jul 15' }],
    phMin: 5.5,
    phIdeal: 6.2,
    rate: 60,
    nitrogen: 0,
    sunNeed: 'full',
    needsBigPlot: true,
    why: 'Summer protein that takes heat, drought and poorer soil than soybeans.',
    words: ['cowpea', 'iron clay', 'iron-clay', 'black-eyed'],
  },
  {
    id: 'corn',
    name: 'Corn',
    group: 'cereal',
    perennial: false,
    windows: [{ from: [4, 15], to: [5, 31], label: 'Apr 15 – May 31' }],
    phMin: 5.8,
    phIdeal: 6.2,
    rate: 15,
    nitrogen: 120,
    sunNeed: 'full',
    needsBigPlot: true,
    why: 'Winter energy and cover; needs a big plot, full sun and plenty of nitrogen.',
    words: ['corn', 'maize'],
  },
  {
    id: 'sorghum',
    name: 'Grain sorghum (milo)',
    group: 'cereal',
    perennial: false,
    windows: [{ from: [5, 1], to: [6, 15], label: 'May 1 – Jun 15' }],
    phMin: 5.5,
    phIdeal: 6.0,
    rate: 10,
    nitrogen: 80,
    sunNeed: 'full',
    needsBigPlot: true,
    why: 'Winter grain and cover that takes drought better than corn.',
    words: ['sorghum', 'milo'],
  },
  {
    id: 'buckwheat',
    name: 'Buckwheat',
    group: 'other',
    perennial: false,
    windows: [{ from: [5, 1], to: [8, 1], label: 'May 1 – Aug 1' }],
    phMin: 5.0,
    phIdeal: 5.8,
    rate: 50,
    nitrogen: 0,
    sunNeed: 'partial',
    needsBigPlot: false,
    why: 'A quick summer smother crop that builds soil before a fall planting.',
    words: ['buckwheat'],
  },
  {
    id: 'sunflower',
    name: 'Sunflowers',
    group: 'other',
    perennial: false,
    windows: [{ from: [4, 15], to: [6, 15], label: 'Apr 15 – Jun 15' }],
    phMin: 6.0,
    phIdeal: 6.5,
    rate: 10,
    nitrogen: 50,
    sunNeed: 'full',
    needsBigPlot: true,
    why: 'Doves and turkeys; deer browse young plants.',
    words: ['sunflower'],
  },
];

export const GROUP_LABELS: Record<CropGroup, string> = {
  legume: 'clovers and cool-season legumes',
  brassica: 'brassicas',
  cereal: 'cereal grains',
  warm_legume: 'summer beans and peas',
  other: 'other',
};

export const SUN_LABELS: Record<Sun, string> = {
  full: 'Full sun (6+ hours)',
  partial: 'Part shade (3 to 6 hours)',
  shade: 'Mostly shade (under 3 hours)',
};

// Windows opening within this many days count as coming up.
export const SOON_DAYS = 90;

// Small plots: under this, beans and peas get eaten before they grow.
export const SMALL_PLOT_ACRES = 1;

const DAY = 86_400_000;
const at = (year: number, [m, d]: [number, number]) => new Date(year, m - 1, d).getTime();

// Crops named in a planting, e.g. "White clover and chicory" -> both.
export function cropsIn(what: string | null): Crop[] {
  if (!what) return [];
  const text = ` ${what.toLowerCase()} `;
  const found: Crop[] = [];
  for (const crop of CROPS) {
    if (crop.id === 'cereal_rye' && /ryegrass|rye grass/.test(text) && !/cereal|winter rye|elbon/.test(text)) continue;
    if (crop.words.some((w) => text.includes(w))) {
      found.push(crop);
    }
  }
  // Specific clovers first, so "clover" alone reads as white clover only when nothing better matched.
  if (found.some((c) => c.id === 'red_clover' || c.id === 'crimson_clover') && !/white|ladino|durana/.test(text)) {
    return found.filter((c) => c.id !== 'white_clover');
  }
  return found;
}

// The newest soil test with a pH.
export function latestTest(area: MapArea): SoilTest | null {
  return soilTests(area).filter((t) => t.ph != null).sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;
}

export function plantings(area: MapArea): PlotEntry[] {
  return plotEntries(area).filter((e) => e.action === 'planted');
}

export type Timing = 'now' | 'soon' | 'later';

export interface Suggestion {
  crop: Crop;
  timing: Timing;
  // The window it falls in, and when that is.
  window: string;
  opensIn: number | null;
  closesIn: number | null;
  // Pounds of seed for this plot.
  seedLbs: number;
  // Nitrogen for this plot (pounds per acre), after any legume credit.
  nitrogen: number;
  notes: string[];
  // Lower is better.
  score: number;
}

// The window a crop is in now, or the next one to open, within the coming year.
function nextWindow(crop: Crop, now: number): { label: string; opensIn: number; closesIn: number } | null {
  const year = new Date(now).getFullYear();
  let best: { label: string; opensIn: number; closesIn: number } | null = null;
  for (const y of [year - 1, year, year + 1]) {
    for (const w of crop.windows) {
      const from = at(y, w.from);
      const to = at(y, w.to) + DAY - 1;
      if (to < now) continue;
      const opensIn = Math.max(0, Math.ceil((from - now) / DAY));
      const closesIn = Math.ceil((to - now) / DAY);
      if (!best || opensIn < best.opensIn) best = { label: w.label, opensIn, closesIn };
    }
  }
  return best;
}

// What fits this plot: by the time of year, its soil pH, sun, size and what
// was planted before. Best first, in three groups: plant now, in the next three
// months, and later.
export function suggestCrops(area: MapArea, sun: Sun | null, now = Date.now()): Suggestion[] {
  const acres = acresOf(area.geometry);
  const test = latestTest(area);
  const ph = test?.ph ?? null;
  const rotation = rotationOf(area, now);
  const credit = rotation.nitrogenCredit;
  const out: Suggestion[] = [];
  for (const crop of CROPS) {
    const w = nextWindow(crop, now);
    if (!w) continue;
    const timing: Timing = w.opensIn === 0 ? 'now' : w.opensIn <= SOON_DAYS ? 'soon' : 'later';
    const notes: string[] = [];
    let score = 0;

    if (ph == null) notes.push('No soil test yet: pH unknown.');
    else if (ph < crop.phMin) {
      notes.push(`pH ${ph} is below the ${crop.phMin} it needs: lime first (lime takes months to work).`);
      score += 40;
    } else if (ph < crop.phIdeal) {
      notes.push(`pH ${ph} will do; it does best at ${crop.phIdeal}+.`);
      score += 8;
    } else notes.push(`pH ${ph} suits it.`);

    if (sun) {
      if (crop.sunNeed === 'full' && sun !== 'full') {
        notes.push('Wants full sun; this plot is shaded.');
        score += sun === 'shade' ? 35 : 15;
      } else if (sun === 'shade' && crop.sunNeed === 'partial') {
        notes.push('Takes part shade, but mostly shade will thin it.');
        score += 10;
      }
    }

    if (crop.needsBigPlot && acres < SMALL_PLOT_ACRES) {
      notes.push(`At ${acres.toFixed(1)} acres, deer may eat it to the ground before it grows.`);
      score += 25;
    }

    // Already growing here: a young perennial stand doesn't need planting again.
    if (crop.perennial && rotation.lastCrops.some((c) => c.id === crop.id) && rotation.standYears !== null && rotation.standYears < 3) {
      notes.unshift('Already growing here: overseed thin spots rather than planting again.');
      score += 50;
    }

    // Rotation: don't follow a crop with the same family (brassicas especially).
    const lastGroups = rotation.lastCrops.map((c) => c.group);
    if (lastGroups.includes(crop.group) && !crop.perennial) {
      if (crop.group === 'brassica') {
        notes.push('Brassicas were planted here last: wait 2 years to keep clubroot and pests down.');
        score += 45;
      } else {
        notes.push(`Same family as the last planting (${GROUP_LABELS[crop.group]}); a change is better.`);
        score += 10;
      }
    }
    if (rotation.followWith.includes(crop.group)) {
      notes.push('A good follow-up to what was planted here last.');
      score -= 8;
    }

    const legume = crop.group === 'legume' || crop.group === 'warm_legume';
    const nitrogen = legume ? 0 : Math.max(0, crop.nitrogen - credit);
    if (!legume && crop.nitrogen > 0 && credit > 0) notes.push(`Needs about ${crop.nitrogen} lb N/acre; the legumes before it cover about ${credit}.`);
    if (legume) notes.push('Makes its own nitrogen (inoculate the seed).');

    score += timing === 'now' ? 0 : timing === 'soon' ? 20 : 60;
    out.push({ crop, timing, window: w.label, opensIn: w.opensIn || null, closesIn: w.closesIn, seedLbs: Math.ceil(crop.rate * acres), nitrogen, notes, score });
  }
  // Best fit first; between equals, the one whose window opens first.
  return out.sort((a, b) => a.score - b.score || (a.opensIn ?? 0) - (b.opensIn ?? 0));
}

// ---------- Rotation ----------

export interface Rotation {
  // The newest planting and its crops.
  last: PlotEntry | null;
  lastCrops: Crop[];
  // Years since a perennial stand (clover, alfalfa, chicory) was planted.
  standYears: number | null;
  advice: string[];
  // Groups that follow well.
  followWith: Crop['group'][];
  // Nitrogen the last legumes leave for the next crop, pounds per acre.
  nitrogenCredit: number;
}

// Nitrogen a legume stand leaves for the crop after it (rules of thumb): a good
// clover or alfalfa stand about 50 lb N/acre, summer beans and peas about 30.
export const LEGUME_CREDIT = { perennial: 50, annual: 30 };

export function rotationOf(area: MapArea, now = Date.now()): Rotation {
  const list = plantings(area);
  const last = list[0] ?? null;
  const lastCrops = cropsIn(last?.what ?? null);
  const advice: string[] = [];
  const followWith: Crop['group'][] = [];
  let nitrogenCredit = 0;
  let standYears: number | null = null;

  if (!last) {
    return { last, lastCrops, standYears, advice: ['Log a planting (Planted, in the plot log) and this suggests what should follow it.'], followWith, nitrogenCredit };
  }
  const age = (now - Date.parse(`${last.date}T12:00:00`)) / (365.25 * DAY);
  const groups = new Set(lastCrops.map((c) => c.group));
  const perennial = lastCrops.find((c) => c.perennial);

  if (lastCrops.length === 0) {
    advice.push(`"${last.what}" isn't one of the crops this knows, so rotation advice is general: change crop families from year to year.`);
  }
  if (perennial) {
    standYears = Math.floor(age);
    if (age >= 3) {
      advice.push(
        `The ${perennial.name.toLowerCase()} was planted ${standYears} years ago. Stands thin and grass moves in after 3 to 5 years: spray the grass, overseed in fall or frost-seed in late winter, or rotate it for a year (brassicas, or wheat and rye) and replant clover after.`,
      );
      followWith.push('brassica', 'cereal');
    } else {
      advice.push(`The ${perennial.name.toLowerCase()} is ${age < 1 ? 'in its first year' : `${standYears} year${standYears === 1 ? '' : 's'} old`}: keep it mowed to 6 to 8 inches before seed heads and spray grass as needed.`);
    }
  }
  if (groups.has('brassica')) {
    advice.push('Brassicas last: plant something else here for 2 years (clubroot and pests build up). Cereal rye or wheat this fall, or soybeans or cowpeas next summer, follow well.');
    followWith.push('cereal', 'warm_legume', 'legume');
  }
  if (groups.has('cereal') && !perennial) {
    advice.push('Cereal grains last: legumes follow well. Frost-seed clover into the standing wheat or rye in February or March, or plant soybeans or cowpeas next summer.');
    followWith.push('legume', 'warm_legume');
  }
  if (groups.has('warm_legume')) {
    advice.push('Summer beans or peas last: broadcast wheat or cereal rye into them in late August or September, before they drop their leaves.');
    followWith.push('cereal', 'brassica');
  }

  // Legume nitrogen for the next crop: within about a year of the stand ending.
  const legumes = lastCrops.filter((c) => c.group === 'legume' || c.group === 'warm_legume');
  if (legumes.length && age < 2) {
    nitrogenCredit = legumes.some((c) => c.perennial) ? LEGUME_CREDIT.perennial : LEGUME_CREDIT.annual;
    const standing = perennial && age < 3;
    advice.push(
      standing
        ? `Nitrogen credit: when you rotate the ${legumes.map((c) => c.name.toLowerCase()).join(' and ')} out, it should leave about ${nitrogenCredit} lb of nitrogen per acre for the next crop, so that crop's fertilizer can carry that much less nitrogen.`
        : `Nitrogen credit: the ${legumes.map((c) => c.name.toLowerCase()).join(' and ')} should leave about ${nitrogenCredit} lb of nitrogen per acre for the next crop, so the next fertilizer can carry that much less nitrogen.`,
    );
  }
  return { last, lastCrops, standYears, advice, followWith: [...new Set(followWith)], nitrogenCredit };
}

// The newest soil test's nitrogen, less the legume credit (lb N per acre).
export function nitrogenAfterCredit(area: MapArea, now = Date.now()): { test: SoilTest; asked: number; credit: number; net: number } | null {
  const test = soilTests(area).filter((t) => t.nLbs != null).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!test || test.nLbs == null) return null;
  const rotation = rotationOf(area, now);
  const credit = rotation.nitrogenCredit;
  // A clover stand still growing: the credit is for the crop after it, not this test.
  if (!credit || (rotation.standYears !== null && rotation.standYears < 3)) return null;
  return { test, asked: test.nLbs, credit, net: Math.max(0, test.nLbs - credit) };
}

// ---------- Soil over time ----------

export type TrendKey = 'ph' | 'p' | 'k' | 'om';

export const TREND_LABELS: Record<TrendKey, { name: string; unit: string; good?: [number, number] }> = {
  ph: { name: 'pH', unit: '', good: [6.0, 7.0] },
  p: { name: 'Phosphorus', unit: 'lb/acre' },
  k: { name: 'Potassium', unit: 'lb/acre' },
  om: { name: 'Organic matter', unit: '%' },
};

// The soil tests over time, oldest first, with P and K in pounds per acre
// (labs report ppm too: 1 ppm is about 2 lb/acre in the top 6 2/3 inches).
export function soilTrend(area: MapArea): { date: string; values: Partial<Record<TrendKey, number>> }[] {
  return soilTests(area)
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((t) => {
      const lb = (v: number | null) => (v == null ? undefined : t.units === 'ppm' ? v * 2 : v);
      const values: Partial<Record<TrendKey, number>> = {};
      if (t.ph != null) values.ph = t.ph;
      if (lb(t.p) !== undefined) values.p = lb(t.p);
      if (lb(t.k) !== undefined) values.k = lb(t.k);
      if (t.om != null) values.om = t.om;
      return { date: t.date, values };
    });
}

// Lime and fertilizer from the plot log, to mark on the soil charts.
export function soilWork(area: MapArea): { date: string; what: 'limed' | 'fertilized' }[] {
  return plotEntries(area)
    .filter((e) => e.action === 'limed' || e.action === 'fertilized')
    .map((e) => ({ date: e.date, what: e.action as 'limed' | 'fertilized' }));
}

// ---------- Browse cages ----------
// An exclusion cage keeps deer off a small patch of the plot. Comparing the
// growth inside and outside shows how hard deer are eating the plot: the share
// eaten is 1 - outside / inside. Rules of thumb: under a quarter is light, a
// quarter to a half moderate, over half heavy (more deer than the plot can feed).

export type BrowseLevel = 'light' | 'moderate' | 'heavy';

export function browseShare(check: Pick<CageCheck, 'insideIn' | 'outsideIn'>): number | null {
  if (!(check.insideIn > 0)) return null;
  return Math.max(0, Math.min(1, 1 - check.outsideIn / check.insideIn));
}

export function browseLevel(share: number): BrowseLevel {
  return share < 0.25 ? 'light' : share <= 0.5 ? 'moderate' : 'heavy';
}

export const BROWSE_ADVICE: Record<BrowseLevel, string> = {
  light: 'Light: the plot is growing faster than deer eat it.',
  moderate: 'Moderate: deer are using it well. Watch it in late summer and winter.',
  heavy: 'Heavy: more deer than the plot can feed. Plant more or bigger plots, tougher crops (clover, chicory, cereal grains), or protect young plantings until they establish.',
};

export function liveCages(area: MapArea): BrowseCage[] {
  return (area.cages ?? []).filter((c) => !c.deletedAt).sort((a, b) => b.setOn.localeCompare(a.setOn));
}

export function cageChecks(cage: BrowseCage): CageCheck[] {
  return cage.checks.filter((c) => !c.deletedAt).sort((a, b) => b.date.localeCompare(a.date));
}
