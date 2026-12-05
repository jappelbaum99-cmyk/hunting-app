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

export type CropGroup = 'legume' | 'brassica' | 'cereal' | 'warm_legume' | 'other' | 'screen';
export type Sun = 'full' | 'partial' | 'shade';
export type Purpose = 'hunting' | 'feeding';
export type HuntSeason = 'early' | 'rut' | 'late' | 'all';
export type Equipment = 'broadcast' | 'drill';
export type Ground = 'wet' | 'normal' | 'dry' | 'rocky';
// When a crop is at its best for deer.
type Peak = 'early' | 'rut' | 'late' | 'summer';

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
  // Deer and ground details (see EXTRAS below).
  wet?: boolean; // takes wet ground
  noWet?: boolean; // rots or fails in wet ground
  dry?: boolean; // takes drought and thin, sandy or rocky soil
  drill?: boolean; // wants a drill or planter (a tractor)
  builder?: boolean; // grows on poor ground and builds the soil
  browseTough?: boolean; // keeps growing under heavy browsing
  needsK?: boolean; // thins out on low potassium
  needsP?: boolean; // establishes poorly on low phosphorus
  purposes?: Purpose[];
  peak?: Peak[];
  // For a screen or cover crop: what it's for, instead of deer food.
  role?: string;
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
    name: 'Brassica blend (turnips, radishes, rape)',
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
    words: ['brassica', 'forage blend'],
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
  {
    id: 'alsike_clover',
    name: 'Alsike clover',
    group: 'legume',
    perennial: true,
    windows: [
      { from: [2, 15], to: [4, 15], label: 'Feb 15 – Apr 15 (frost seed in Feb–Mar)' },
      { from: [8, 15], to: [9, 30], label: 'Aug 15 – Sep 30' },
    ],
    phMin: 5.5,
    phIdeal: 6.2,
    rate: 6,
    nitrogen: 0,
    sunNeed: 'partial',
    needsBigPlot: false,
    why: 'The clover for wet, acid ground where ladino struggles; lasts 2 to 3 years. Mix it with ladino.',
    words: ['alsike'],
  },
  {
    id: 'berseem_clover',
    name: 'Berseem clover',
    group: 'legume',
    perennial: false,
    windows: [
      { from: [3, 1], to: [4, 15], label: 'Mar 1 – Apr 15' },
      { from: [8, 15], to: [9, 20], label: 'Aug 15 – Sep 20' },
    ],
    phMin: 6.2,
    phIdeal: 6.5,
    rate: 15,
    nitrogen: 0,
    sunNeed: 'partial',
    needsBigPlot: false,
    why: 'A fast annual clover that regrows after browsing; most die in a hard Missouri winter, so treat it as fall forage.',
    words: ['berseem'],
  },
  {
    id: 'balansa_clover',
    name: 'Balansa clover',
    group: 'legume',
    perennial: false,
    windows: [{ from: [8, 15], to: [10, 1], label: 'Aug 15 – Oct 1' }],
    phMin: 5.5,
    phIdeal: 6.5,
    rate: 6,
    nitrogen: 0,
    sunNeed: 'partial',
    needsBigPlot: false,
    why: 'Tiny-seeded annual clover that takes wet ground and reseeds itself if left to flower in spring.',
    words: ['balansa'],
  },
  {
    id: 'arrowleaf_clover',
    name: 'Arrowleaf clover',
    group: 'legume',
    perennial: false,
    windows: [{ from: [8, 15], to: [9, 30], label: 'Aug 15 – Sep 30' }],
    phMin: 5.8,
    phIdeal: 6.5,
    rate: 8,
    nitrogen: 0,
    sunNeed: 'full',
    needsBigPlot: false,
    why: 'An annual that stays green into late spring, after crimson fades; needs well drained ground.',
    words: ['arrowleaf'],
  },
  {
    id: 'birdsfoot_trefoil',
    name: 'Birdsfoot trefoil',
    group: 'legume',
    perennial: true,
    windows: [
      { from: [3, 1], to: [4, 30], label: 'Mar 1 – Apr 30' },
      { from: [8, 1], to: [9, 1], label: 'Aug 1 – Sep 1' },
    ],
    phMin: 5.5,
    phIdeal: 6.2,
    rate: 6,
    nitrogen: 0,
    sunNeed: 'partial',
    needsBigPlot: false,
    why: 'A long-lived legume for poor, wet or low-pH ground where clover fails; slow to start.',
    words: ['trefoil', 'birdsfoot'],
  },
  {
    id: 'hairy_vetch',
    name: 'Hairy vetch',
    group: 'legume',
    perennial: false,
    windows: [{ from: [8, 25], to: [10, 15], label: 'Aug 25 – Oct 15' }],
    phMin: 5.5,
    phIdeal: 6.5,
    rate: 25,
    nitrogen: 0,
    sunNeed: 'partial',
    needsBigPlot: false,
    why: 'A winter legume that fixes a lot of nitrogen; climbs cereal rye in a mix. Can come back as a weed in grain fields.',
    words: ['vetch'],
  },
  {
    id: 'lablab',
    name: 'Lablab',
    group: 'warm_legume',
    perennial: false,
    windows: [{ from: [5, 15], to: [7, 1], label: 'May 15 – Jul 1' }],
    phMin: 5.5,
    phIdeal: 6.5,
    rate: 20,
    nitrogen: 0,
    sunNeed: 'full',
    needsBigPlot: false,
    why: 'Summer protein that keeps growing under browsing and drought better than soybeans.',
    words: ['lablab'],
  },
  {
    id: 'field_peas',
    name: 'Spring field peas',
    group: 'legume',
    perennial: false,
    windows: [{ from: [3, 1], to: [4, 15], label: 'Mar 1 – Apr 15' }],
    phMin: 6.0,
    phIdeal: 6.5,
    rate: 70,
    nitrogen: 0,
    sunNeed: 'partial',
    needsBigPlot: true,
    why: 'Early spring and summer forage; deer eat them hard, so plant with oats.',
    words: ['field pea', 'spring pea'],
  },
  {
    id: 'turnips',
    name: 'Turnips',
    group: 'brassica',
    perennial: false,
    windows: [{ from: [8, 1], to: [9, 1], label: 'Aug 1 – Sep 1' }],
    phMin: 5.8,
    phIdeal: 6.3,
    rate: 4,
    nitrogen: 60,
    sunNeed: 'full',
    needsBigPlot: false,
    why: 'Leaves in fall, then bulbs deer dig for after hard frost: a late-season draw.',
    words: ['turnip', 'purple top'],
  },
  {
    id: 'radishes',
    name: 'Radishes (daikon, tillage)',
    group: 'brassica',
    perennial: false,
    windows: [{ from: [8, 1], to: [9, 10], label: 'Aug 1 – Sep 10' }],
    phMin: 5.8,
    phIdeal: 6.3,
    rate: 6,
    nitrogen: 50,
    sunNeed: 'full',
    needsBigPlot: false,
    why: 'Fast, sweet leaves and a long root that drills through hardpan, then rots and leaves channels for water.',
    words: ['radish', 'daikon'],
  },
  {
    id: 'rape',
    name: 'Rape (dwarf essex)',
    group: 'brassica',
    perennial: false,
    windows: [{ from: [8, 1], to: [9, 1], label: 'Aug 1 – Sep 1' }],
    phMin: 5.8,
    phIdeal: 6.3,
    rate: 6,
    nitrogen: 60,
    sunNeed: 'full',
    needsBigPlot: false,
    why: 'Leafy and fast; regrows after browsing and sweetens after frost.',
    words: ['rape', 'dwarf essex'],
  },
  {
    id: 'kale_collards',
    name: 'Kale and forage collards',
    group: 'brassica',
    perennial: false,
    windows: [{ from: [8, 1], to: [9, 1], label: 'Aug 1 – Sep 1' }],
    phMin: 5.8,
    phIdeal: 6.3,
    rate: 5,
    nitrogen: 60,
    sunNeed: 'full',
    needsBigPlot: false,
    why: 'The brassicas that stay green longest through hard cold.',
    words: ['kale', 'collard'],
  },
  {
    id: 'rutabagas',
    name: 'Rutabagas (swedes)',
    group: 'brassica',
    perennial: false,
    windows: [{ from: [7, 25], to: [8, 25], label: 'Jul 25 – Aug 25' }],
    phMin: 5.8,
    phIdeal: 6.3,
    rate: 3,
    nitrogen: 60,
    sunNeed: 'full',
    needsBigPlot: false,
    why: 'Big bulbs for the coldest part of late season; plant earlier than turnips.',
    words: ['rutabaga', 'swede'],
  },
  {
    id: 'triticale',
    name: 'Triticale',
    group: 'cereal',
    perennial: false,
    windows: [{ from: [9, 1], to: [10, 31], label: 'Sep 1 – Oct 31' }],
    phMin: 5.5,
    phIdeal: 6.0,
    rate: 100,
    nitrogen: 40,
    sunNeed: 'partial',
    needsBigPlot: false,
    why: 'A wheat and rye cross: as tough as rye and as tasty as wheat.',
    words: ['triticale'],
  },
  {
    id: 'barley',
    name: 'Winter barley',
    group: 'cereal',
    perennial: false,
    windows: [{ from: [9, 1], to: [10, 15], label: 'Sep 1 – Oct 15' }],
    phMin: 6.0,
    phIdeal: 6.5,
    rate: 100,
    nitrogen: 40,
    sunNeed: 'partial',
    needsBigPlot: false,
    why: 'A fall grain that takes more shade than most; dislikes acid or wet soil.',
    words: ['barley'],
  },
  {
    id: 'plantain',
    name: 'Forage plantain',
    group: 'other',
    perennial: true,
    windows: [
      { from: [3, 1], to: [4, 30], label: 'Mar 1 – Apr 30' },
      { from: [8, 15], to: [9, 15], label: 'Aug 15 – Sep 15' },
    ],
    phMin: 5.5,
    phIdeal: 6.0,
    rate: 4,
    nitrogen: 30,
    sunNeed: 'partial',
    needsBigPlot: false,
    why: 'Drought tough and high in minerals; mix 2 to 3 lb/acre with clover and chicory.',
    words: ['plantain'],
  },
  {
    id: 'sugar_beets',
    name: 'Sugar beets',
    group: 'other',
    perennial: false,
    windows: [{ from: [7, 15], to: [8, 15], label: 'Jul 15 – Aug 15' }],
    phMin: 6.0,
    phIdeal: 6.5,
    rate: 3,
    nitrogen: 60,
    sunNeed: 'full',
    needsBigPlot: false,
    why: 'Sweet roots and tops for late season; often mixed with brassicas.',
    words: ['sugar beet', 'beets'],
  },
  {
    id: 'millet',
    name: 'Millet (browntop, proso)',
    group: 'other',
    perennial: false,
    windows: [{ from: [5, 15], to: [7, 31], label: 'May 15 – Jul 31' }],
    phMin: 5.5,
    phIdeal: 6.0,
    rate: 20,
    nitrogen: 30,
    sunNeed: 'full',
    needsBigPlot: false,
    why: 'Mostly for doves and turkeys; deer use it little. A quick summer cover.',
    words: ['millet', 'browntop', 'proso'],
  },
  {
    id: 'egyptian_wheat',
    name: 'Egyptian wheat (screen)',
    group: 'screen',
    perennial: false,
    windows: [{ from: [5, 1], to: [6, 30], label: 'May 1 – Jun 30' }],
    phMin: 5.5,
    phIdeal: 6.0,
    rate: 15,
    nitrogen: 60,
    sunNeed: 'full',
    needsBigPlot: false,
    why: 'Grows 8 to 12 feet and stands through winter: a screen to hide trails, stands and plot edges.',
    words: ['egyptian wheat'],
  },
  {
    id: 'sorghum_sudan',
    name: 'Sorghum-sudangrass (screen, cover)',
    group: 'screen',
    perennial: false,
    windows: [{ from: [5, 15], to: [7, 15], label: 'May 15 – Jul 15' }],
    phMin: 5.5,
    phIdeal: 6.0,
    rate: 40,
    nitrogen: 60,
    sunNeed: 'full',
    needsBigPlot: false,
    why: 'Tall, fast summer growth: a screen, or mowed for a huge amount of organic matter. Wilted regrowth after frost can harm livestock.',
    words: ['sudan'],
  },
  {
    id: 'sunn_hemp',
    name: 'Sunn hemp (cover)',
    group: 'screen',
    perennial: false,
    windows: [{ from: [5, 15], to: [7, 31], label: 'May 15 – Jul 31' }],
    phMin: 5.5,
    phIdeal: 6.5,
    rate: 25,
    nitrogen: 0,
    sunNeed: 'full',
    needsBigPlot: false,
    why: 'A fast summer legume cover: lots of biomass and nitrogen to build a worn-out plot before fall planting.',
    words: ['sunn hemp'],
  },
];


// Deer and ground details for each crop (rules of thumb).
const EXTRAS: Record<string, Partial<Crop>> = {
  white_clover: { wet: true, browseTough: true, needsK: true, needsP: true, purposes: ['feeding', 'hunting'], peak: ['early', 'rut', 'summer'] },
  red_clover: { dry: true, needsP: true, purposes: ['feeding'], peak: ['early', 'summer'] },
  crimson_clover: { builder: true, purposes: ['hunting', 'feeding'], peak: ['rut', 'late'] },
  alfalfa: { noWet: true, dry: true, needsK: true, needsP: true, purposes: ['feeding'], peak: ['early', 'summer'] },
  chicory: { noWet: true, dry: true, browseTough: true, purposes: ['feeding'], peak: ['early', 'summer'] },
  brassicas: { noWet: true, purposes: ['hunting'], peak: ['late'] },
  cereal_rye: { wet: true, dry: true, builder: true, browseTough: true, purposes: ['hunting'], peak: ['rut', 'late'] },
  wheat: { browseTough: true, purposes: ['hunting'], peak: ['rut', 'late'] },
  oats: { purposes: ['hunting'], peak: ['early', 'rut'] },
  winter_peas: { purposes: ['hunting'], peak: ['early'] },
  soybeans: { drill: true, needsK: true, purposes: ['feeding', 'hunting'], peak: ['summer', 'late'] },
  cowpeas: { dry: true, builder: true, purposes: ['feeding'], peak: ['summer'] },
  corn: { drill: true, purposes: ['feeding', 'hunting'], peak: ['late'] },
  sorghum: { drill: true, dry: true, purposes: ['feeding', 'hunting'], peak: ['late'] },
  buckwheat: { dry: true, builder: true, peak: ['summer'], role: 'Soil builder and smother crop' },
  sunflower: { drill: true, dry: true, peak: ['summer'], role: 'Doves and turkeys' },
  alsike_clover: { wet: true, purposes: ['feeding'], peak: ['early', 'summer'] },
  berseem_clover: { purposes: ['hunting', 'feeding'], peak: ['early', 'rut'] },
  balansa_clover: { wet: true, builder: true, purposes: ['feeding'], peak: ['early'] },
  arrowleaf_clover: { noWet: true, dry: true, purposes: ['feeding'], peak: ['early'] },
  birdsfoot_trefoil: { wet: true, dry: true, builder: true, purposes: ['feeding'], peak: ['summer'] },
  hairy_vetch: { builder: true, purposes: ['feeding'], peak: ['early'] },
  lablab: { dry: true, browseTough: true, purposes: ['feeding'], peak: ['summer'] },
  field_peas: { purposes: ['hunting', 'feeding'], peak: ['summer'] },
  turnips: { noWet: true, purposes: ['hunting'], peak: ['late'] },
  radishes: { noWet: true, builder: true, purposes: ['hunting'], peak: ['rut', 'late'] },
  rape: { noWet: true, browseTough: true, purposes: ['hunting'], peak: ['rut', 'late'] },
  kale_collards: { noWet: true, purposes: ['hunting'], peak: ['late'] },
  rutabagas: { noWet: true, purposes: ['hunting'], peak: ['late'] },
  triticale: { dry: true, browseTough: true, purposes: ['hunting'], peak: ['rut', 'late'] },
  barley: { noWet: true, purposes: ['hunting'], peak: ['rut', 'late'] },
  plantain: { dry: true, browseTough: true, purposes: ['feeding'], peak: ['early', 'summer'] },
  sugar_beets: { noWet: true, purposes: ['hunting'], peak: ['late'] },
  millet: { dry: true, peak: ['summer'], role: 'Doves and turkeys' },
  egyptian_wheat: { drill: true, role: 'Screen' },
  sorghum_sudan: { dry: true, builder: true, role: 'Screen or soil builder' },
  sunn_hemp: { builder: true, role: 'Soil builder (summer cover)' },
};
for (const crop of CROPS) Object.assign(crop, EXTRAS[crop.id] ?? {});

// Plantings to warn about if typed into a plot log.
export const CROP_WARNINGS: { words: RegExp; text: string }[] = [
  { words: /annual ryegrass|\bryegrass|rye grass/, text: 'Annual ryegrass is hard to kill and chokes out clover; most extension guides warn against it in food plots. Cereal (winter) rye is the one to plant.' },
  { words: /sericea/, text: 'Sericea lespedeza is invasive in Missouri; please don\'t plant it.' },
];

export function plantingWarnings(what: string | null): string[] {
  if (!what) return [];
  const text = what.toLowerCase();
  return CROP_WARNINGS.filter((w) => w.words.test(text)).map((w) => w.text);
}

export const GROUP_LABELS: Record<CropGroup, string> = {
  legume: 'clovers and cool-season legumes',
  brassica: 'brassicas',
  cereal: 'cereal grains',
  warm_legume: 'summer beans and peas',
  other: 'other',
  screen: 'screens and cover crops',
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
    // "Buckwheat" and "Egyptian wheat" aren't wheat; "sorghum-sudangrass" isn't milo; "winter peas" aren't field peas.
    if (crop.id === 'wheat' && (/egyptian/.test(text) || !/(^|[^k])wheat/.test(text.replace(/buckwheat/g, '')))) continue;
    if (crop.id === 'sorghum' && /sudan/.test(text)) continue;
    if (crop.words.some((w) => text.includes(w))) {
      found.push(crop);
    }
  }
  // Specific clovers first, so "clover" alone reads as white clover only when nothing better matched.
  if (found.some((c) => c.group === 'legume' && /clover/.test(c.name) && c.id !== 'white_clover') && !/white|ladino|durana/.test(text)) {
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

export type CheckTone = 'ok' | 'warn' | 'bad';
export interface Check {
  tone: CheckTone;
  text: string;
}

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
  // Each thing checked: fits, a caution, or a problem.
  checks: Check[];
  // A soil builder worth planting while the soil is fixed.
  builder: boolean;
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

// ---------- The soil report card ----------
// Ratings are rules of thumb for food plots (phosphorus and potassium in
// pounds per acre as most labs report them; ppm is doubled first).

export type Rating = 'low' | 'fair' | 'good' | 'high';
export interface SoilRow {
  key: 'ph' | 'p' | 'k' | 'om' | 'cec';
  label: string;
  value: string;
  rating: Rating;
  meaning: string;
}

export interface SoilReport {
  test: SoilTest;
  rows: SoilRow[];
  // The one thing holding the plot back most, or null when nothing is low.
  limiting: SoilRow | null;
  // Soil this poor is worth a season of soil builders before the target crop.
  needsBuilding: boolean;
  // Low phosphorus or potassium, low organic matter, and a sandy soil, for the crop checks.
  lowP: boolean;
  lowK: boolean;
  lowOm: boolean;
  sandy: boolean;
}

export function soilReport(test: SoilTest | null): SoilReport | null {
  if (!test) return null;
  const lb = (v: number | null) => (v == null ? null : test.units === 'ppm' ? v * 2 : v);
  const p = lb(test.p);
  const k = lb(test.k);
  const rows: SoilRow[] = [];
  if (test.ph != null) {
    const ph = test.ph;
    rows.push({
      key: 'ph',
      label: 'pH',
      value: String(ph),
      rating: ph < 5.5 ? 'low' : ph < 6.0 ? 'fair' : ph <= 7.0 ? 'good' : 'high',
      meaning:
        ph < 5.5
          ? 'Too acid for clover and alfalfa; most nutrients are locked up. Lime first.'
          : ph < 6.0
            ? 'A little acid: grains and brassicas will do; lime before clover.'
            : ph <= 7.0
              ? 'Right where most food plot crops do best.'
              : 'Alkaline: some nutrients get harder for plants to use. No lime.',
    });
  }
  if (p != null) {
    rows.push({
      key: 'p',
      label: 'Phosphorus',
      value: `${Math.round(p)} lb/ac`,
      rating: p < 25 ? 'low' : p < 45 ? 'fair' : 'good',
      meaning: p < 25 ? 'Low: clover and alfalfa start slowly. Buckwheat and cereal rye can use what little is there.' : p < 45 ? 'Medium: fine for most crops; legumes like a little more.' : 'Plenty.',
    });
  }
  if (k != null) {
    rows.push({
      key: 'k',
      label: 'Potassium',
      value: `${Math.round(k)} lb/ac`,
      rating: k < 160 ? 'low' : k < 250 ? 'fair' : 'good',
      meaning: k < 160 ? 'Low: clover and alfalfa stands thin out and die early. Fix it before a perennial planting.' : k < 250 ? 'Medium: fine for annuals; clover likes more.' : 'Plenty.',
    });
  }
  if (test.om != null) {
    rows.push({
      key: 'om',
      label: 'Organic matter',
      value: `${test.om}%`,
      rating: test.om < 2 ? 'low' : test.om < 3.5 ? 'fair' : 'good',
      meaning: test.om < 2 ? 'Low: dries out fast and holds little. Build it with cover crops and no tilling.' : test.om < 3.5 ? 'Average; no-till and cover crops will raise it.' : 'Rich, living soil.',
    });
  }
  if (test.cec != null) {
    rows.push({
      key: 'cec',
      label: 'CEC',
      value: String(test.cec),
      rating: test.cec < 8 ? 'low' : test.cec <= 20 ? 'good' : 'high',
      meaning: test.cec < 8 ? 'Sandy or rocky: drains fast and holds little; feed it a little at a time.' : test.cec <= 20 ? 'A loam: holds water and nutrients well.' : 'Heavy clay: holds a lot but drains slowly; wet in spring.',
    });
  }
  // The limiting factor: pH first when low, then potassium, phosphorus and organic matter.
  const order: SoilRow['key'][] = ['ph', 'k', 'p', 'om'];
  const lowRows = order.map((key) => rows.find((r) => r.key === key && r.rating === 'low')).filter((r): r is SoilRow => !!r);
  const fairPh = rows.find((r) => r.key === 'ph' && r.rating === 'fair');
  const limiting = lowRows[0] ?? fairPh ?? null;
  return {
    test,
    rows,
    limiting,
    needsBuilding: lowRows.length >= 2 || (test.ph != null && test.ph < 5.5),
    lowP: p != null && p < 25,
    lowK: k != null && k < 160,
    lowOm: test.om != null && test.om < 2,
    sandy: test.cec != null && test.cec < 8,
  };
}

// ---------- What fits ----------

export interface PlotGoalView {
  purpose: Purpose | null;
  // Whether the purpose was guessed (a stand is close by) rather than picked.
  guessed: boolean;
  season: HuntSeason | null;
  equipment: Equipment | null;
  ground: Ground | null;
}

// The plot's goal, with Hunting guessed when a stand is close and none was picked.
export function goalOf(area: MapArea, nearStand = false): PlotGoalView {
  const g = area.goal ?? {};
  const purpose = g.purpose ?? (nearStand ? 'hunting' : null);
  return { purpose, guessed: !g.purpose && nearStand, season: g.season ?? null, equipment: g.equipment ?? null, ground: g.ground ?? null };
}

// The newest browse cage reading, 0-1.
function browsePressure(area: MapArea): number | null {
  const checks = (area.cages ?? []).filter((c) => !c.deletedAt).flatMap((c) => c.checks.filter((k) => !k.deletedAt));
  const latest = checks.sort((a, b) => b.date.localeCompare(a.date))[0];
  return latest ? browseShare(latest) : null;
}

const SEASON_WORDS: Record<HuntSeason, string> = { early: 'early bow season', rut: 'the rut', late: 'late season', all: 'all season' };

// What fits this plot: the time of year, the soil test (pH, phosphorus,
// potassium, organic matter, texture), sun, size, ground, what it's for and
// when it's hunted, the equipment, browse pressure and what was planted before.
// Best first. Screens and cover crops come out in their own list (crop.group 'screen').
export function suggestCrops(area: MapArea, sun: Sun | null, now = Date.now(), opts: { nearStand?: boolean } = {}): Suggestion[] {
  const acres = acresOf(area.geometry);
  const test = latestTest(area);
  const report = soilReport(test);
  const ph = test?.ph ?? null;
  const rotation = rotationOf(area, now);
  const credit = rotation.nitrogenCredit;
  const goal = goalOf(area, opts.nearStand);
  const pressure = browsePressure(area);
  const dryGround = goal.ground === 'dry' || goal.ground === 'rocky' || !!report?.sandy;
  const out: Suggestion[] = [];
  for (const crop of CROPS) {
    const w = nextWindow(crop, now);
    if (!w) continue;
    const timing: Timing = w.opensIn === 0 ? 'now' : w.opensIn <= SOON_DAYS ? 'soon' : 'later';
    const checks: Check[] = [];
    const ok = (text: string) => checks.push({ tone: 'ok', text });
    const warn = (text: string, cost: number) => {
      checks.push({ tone: 'warn', text });
      score += cost;
    };
    const bad = (text: string, cost: number) => {
      checks.push({ tone: 'bad', text });
      score += cost;
    };
    let score = 0;

    // Soil test.
    if (ph == null) checks.push({ tone: 'warn', text: 'No soil test yet: pH unknown.' });
    else if (ph < crop.phMin) bad(`pH ${ph} is below the ${crop.phMin} it needs: lime first.`, 40);
    else if (ph < crop.phIdeal) warn(`pH ${ph} will do; best at ${crop.phIdeal}+.`, 8);
    else ok(`pH ${ph} suits it.`);
    if (report?.lowK && crop.needsK) warn('Low potassium: it will thin out; fix potassium first or plant a grain this year.', 18);
    if (report?.lowP && crop.needsP) warn('Low phosphorus: slow to establish.', 10);
    if (report?.lowOm && !crop.dry && !crop.builder) warn('Low organic matter: dries out fast; tougher crops do better until it builds.', 6);
    if (crop.builder && report?.needsBuilding && (ph == null || ph >= crop.phMin)) {
      ok('Builds poor soil while you fix it.');
      score -= 12;
    }

    // The plot.
    if (sun) {
      if (crop.sunNeed === 'full' && sun !== 'full') bad('Wants full sun; this plot is shaded.', sun === 'shade' ? 35 : 15);
      else if (sun === 'shade' && crop.sunNeed === 'partial') warn('Takes part shade, but mostly shade will thin it.', 10);
      else ok(crop.sunNeed === 'partial' ? 'Takes part shade.' : 'Gets the full sun it needs.');
    }
    if (crop.needsBigPlot && acres < SMALL_PLOT_ACRES) bad(`At ${acres.toFixed(1)} acres, deer may eat it to the ground before it grows.`, 25);
    if (goal.ground === 'wet') {
      if (crop.noWet) bad('Fails in wet ground.', 35);
      else if (crop.wet) ok('Takes wet ground.');
    }
    if (dryGround) {
      if (crop.dry) ok(goal.ground === 'rocky' ? 'Handles thin, rocky soil.' : 'Takes dry, sandy ground.');
      else if (crop.id === 'white_clover' || crop.id === 'alsike_clover') warn('Struggles in dry or sandy ground.', 12);
    }

    // What it's for.
    if (crop.group !== 'screen' && goal.purpose) {
      if (crop.purposes?.includes(goal.purpose)) {
        ok(goal.purpose === 'hunting' ? 'Draws deer in daylight during season: good for a hunting plot.' : 'Year-round nutrition: good for a feeding plot.');
        score -= 6;
      } else if (crop.role) warn(`${crop.role}, not much deer food.`, 20);
      else warn(goal.purpose === 'hunting' ? 'Better as a feeding plot crop.' : 'More of a hunting plot draw than a feeding crop.', 8);
    }
    if (goal.season && goal.season !== 'all' && crop.peak) {
      if (crop.peak.includes(goal.season)) {
        ok(`At its best for ${SEASON_WORDS[goal.season]}.`);
        score -= 8;
      } else if (crop.group !== 'screen') warn(`Not at its best for ${SEASON_WORDS[goal.season]}.`, 8);
    }
    if (goal.equipment === 'broadcast' && crop.drill) bad('Needs a drill or planter; broadcasting gives a poor stand.', 30);
    if (goal.ground === 'rocky' && crop.drill) warn('Hard to drill in rocky ground.', 10);
    if (pressure != null && pressure > 0.5) {
      if (crop.browseTough) ok('Holds up under the heavy browsing the cage shows.');
      else if (crop.group !== 'screen') warn('Heavy browsing (from the cage): it may be eaten down; plant big or with a grain.', 12);
    }

    // Already growing, and rotation.
    if (crop.perennial && rotation.lastCrops.some((c) => c.id === crop.id) && rotation.standYears !== null && rotation.standYears < 3) {
      checks.unshift({ tone: 'warn', text: 'Already growing here: overseed thin spots rather than planting again.' });
      score += 50;
    }
    const lastGroups = rotation.lastCrops.map((c) => c.group);
    if (lastGroups.includes(crop.group) && !crop.perennial && crop.group !== 'screen') {
      if (crop.group === 'brassica') bad('Brassicas were planted here last: wait 2 years to keep clubroot and pests down.', 45);
      else warn(`Same family as the last planting (${GROUP_LABELS[crop.group]}); a change is better.`, 10);
    }
    if (rotation.followWith.includes(crop.group)) {
      ok('A good follow-up to what was planted here last.');
      score -= 8;
    }

    // Nitrogen.
    const legume = crop.group === 'legume' || crop.group === 'warm_legume' || crop.id === 'sunn_hemp';
    const nitrogen = legume ? 0 : Math.max(0, crop.nitrogen - credit);
    if (!legume && crop.nitrogen > 0 && credit > 0) ok(`Needs about ${crop.nitrogen} lb N/acre; the legumes before it cover about ${credit}.`);
    if (legume) ok('Makes its own nitrogen (inoculate the seed).');

    score += timing === 'now' ? 0 : timing === 'soon' ? 20 : 60;
    out.push({
      crop,
      timing,
      window: w.label,
      opensIn: w.opensIn || null,
      closesIn: w.closesIn,
      seedLbs: Math.ceil(crop.rate * acres),
      nitrogen,
      checks,
      builder: !!crop.builder && !!report?.needsBuilding && (ph == null || ph >= crop.phMin),
      score,
    });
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
