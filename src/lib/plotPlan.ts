// A food plot's plan: what to do first, what comes next once results are in,
// and a month-by-month year built on soil health (regenerative) practices:
// disturb the soil as little as possible, keep it covered, keep living roots in
// it all year, grow a mix rather than one crop, and let animals (the deer) use it.
// Herbicide and bagged fertilizer are fallbacks, not the plan.
//
// The steps read what the plot already knows (soil tests, the plot log, health
// checks, the plot's goal), so entering results or logging work moves the plan
// along. Missouri timing, as in the University of Missouri and Missouri
// Department of Conservation guides.
import { acresOf } from '@/lib/geo';
import { goalOf, latestTest, plantings, rotationOf, SMALL_PLOT_ACRES, soilReport, suggestCrops, type Sun } from '@/lib/foodPlots';
import { plotEntries } from '@/lib/plotLog';
import { bestBlend, formatNumber, LIME_BAG_LB, limeFor, needsFertilizer, planBlend } from '@/lib/soil';
import type { MapArea, ScheduleWork, SoilHealthCheck, SoilTest, WorkSchedule } from '@/types/models';

export type StepState = 'done' | 'now' | 'later';
export type StepAction = 'soil_test' | 'log_limed' | 'log_fertilized' | 'log_planted' | 'health' | 'board';

export interface PlanStep {
  id: string;
  title: string;
  state: StepState;
  // One line on where it stands (what's done, or what to do).
  status: string;
  why: string;
  how: string[];
  action?: StepAction;
  // Text for an Action Board card.
  boardText?: string;
}

export interface PlanOptions {
  // A stand is close by (the plot's purpose is then guessed as Hunting).
  nearStand?: boolean;
}

const YEAR = 365.25 * 86_400_000;
const RETEST_YEARS = 3;
// Poultry litter, roughly, per ton (it varies a lot; ask for the analysis).
const LITTER_P_PER_TON = 55;
const LITTER_K_PER_TON = 40;

const age = (date: string, now: number) => (now - Date.parse(`${date}T12:00:00`)) / YEAR;
const tons = (n: number) => (n < 1 ? n.toFixed(1) : String(Math.round(n * 10) / 10));

// Work logged on the plot on or after a date.
const loggedSince = (area: MapArea, action: string, date: string | null) =>
  plotEntries(area).some((e) => e.action === action && (!date || e.date >= date));

// The newest soil test, when it's recent enough to plan from.
function currentTest(area: MapArea, now: number): SoilTest | null {
  const test = latestTest(area);
  return test && age(test.date, now) < RETEST_YEARS ? test : null;
}

export function healthChecks(area: MapArea): SoilHealthCheck[] {
  return (area.healthChecks ?? []).filter((c) => !c.deletedAt).sort((a, b) => b.date.localeCompare(a.date));
}

export function plotSteps(area: MapArea, sun: Sun | null, now = Date.now(), opts: PlanOptions = {}): PlanStep[] {
  const name = area.name || 'the food plot';
  const acres = acresOf(area.geometry);
  const steps: PlanStep[] = [];
  const any = latestTest(area);
  const test = currentTest(area, now);
  const tested = test !== null;
  const report = soilReport(test);

  // 1. Soil test, read as a report card.
  steps.push({
    id: 'test',
    title: 'Soil test',
    state: tested ? 'done' : 'now',
    status: tested
      ? `Tested ${new Date(`${test.date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}. ${report?.limiting ? `Biggest problem: ${report.limiting.key === 'ph' ? 'pH' : report.limiting.label.toLowerCase()} (${report.limiting.value}).` : 'Nothing is low.'} Retest by ${new Date(Date.parse(`${test.date}T12:00:00`) + RETEST_YEARS * YEAR).getFullYear()}.`
      : any
        ? `The last test is from ${any.date.slice(0, 4)}, more than ${RETEST_YEARS} years ago. Test again before spending on lime or seed.`
        : 'Start here: everything else depends on the soil test.',
    why: 'pH, phosphorus, potassium and organic matter decide what will grow and what the soil needs. Guessing wastes seed and lime, and most failed plots are acid soil.',
    how: [
      'Take 10 to 15 cores, 4 to 6 inches deep, in a zigzag across the plot (skip odd spots like an old brush pile).',
      'Mix them in a clean plastic bucket and send about 2 cups to the University of Missouri soil lab through your county extension office (a small fee). Ask for food plot, name the crop, and ask for organic matter.',
      'Best in late winter or early fall, 3 to 6 months before planting, so lime has time to work.',
      'On the phone: Map tab › Soil test drops a pin at each core. Then add the results here; the report card below reads them.',
    ],
    action: 'soil_test',
    boardText: `Soil test ${name}: 10 to 15 cores, 4 to 6 in deep, send to the MU soil lab`,
  });

  // 2. Lime.
  const lime = test ? limeFor(test, acres) : null;
  const limedSince = test ? loggedSince(area, 'limed', test.date) : false;
  const acid = test?.ph != null && test.ph < 6.0;
  steps.push({
    id: 'lime',
    title: 'Lime',
    state: !tested ? 'later' : limedSince || (!lime && !acid) ? 'done' : 'now',
    status: !tested
      ? 'After the soil test: it says whether lime is needed and how much.'
      : limedSince
        ? 'Limed since the soil test. It keeps working for months; the next test shows the change.'
        : lime
          ? `The test asks for about ${formatNumber(lime.tons)} tons for this plot (${lime.bags.toLocaleString()} ${LIME_BAG_LB}-lb bags).`
          : acid
            ? `pH ${test!.ph} is acid, but the lime number isn't entered. Add it from the lab report.`
            : `pH ${test!.ph}: no lime needed.`,
    why: 'Acid soil locks up phosphorus and starves clover and most plot crops. Lime is natural ground rock and the cheapest fix there is, but it works slowly.',
    how: [
      'Spread it as soon as you can: fall for spring plantings, spring for fall plantings. It takes 3 to 6 months to move the pH.',
      'Bulk ag lime spread by the co-op is far cheaper than bags; pelletized bags are handy for small plots.',
      'Without tilling, lime works down from the surface slowly. Over about 2 tons an acre, split it across two years.',
    ],
    action: 'log_limed',
    boardText: lime ? `Lime ${name}: ${formatNumber(lime.tons)} tons (${lime.bags.toLocaleString()} ${LIME_BAG_LB}-lb bags)` : `Lime ${name}`,
  });

  // 3. Feed the soil: natural sources first, bags as a fallback.
  const needs = test ? needsFertilizer(test) : false;
  const blend = test && needs ? (test.blend ?? bestBlend(test)) : null;
  const plan = test && blend ? planBlend(test, blend, acres) : null;
  const fedSince = test ? loggedSince(area, 'fertilized', test.date) : false;
  const pNeed = test?.pLbs ?? 0;
  const kNeed = test?.kLbs ?? 0;
  const litterTons = Math.max(pNeed / LITTER_P_PER_TON, kNeed / LITTER_K_PER_TON) * acres;
  steps.push({
    id: 'fertilize',
    title: 'Feed the soil (only what the test asks for)',
    state: !tested ? 'later' : fedSince || !needs ? 'done' : 'now',
    status: !tested
      ? 'After the soil test.'
      : fedSince
        ? 'Fed since the soil test.'
        : needs && litterTons > 0
          ? `About ${tons(litterTons)} tons of poultry litter (or composted manure) covers what it asks for${plan ? `; or ${Math.round(plan.pounds).toLocaleString()} lb of ${plan.blend} (${plan.bags} bags)` : ''}.`
          : needs
            ? 'The test asks for nitrogen only: plant a legume (clover, peas, vetch) instead of buying it.'
            : 'The test asks for none.',
    why: 'Natural sources feed the soil life as well as the plant and build organic matter. Legumes pull nitrogen from the air for free. Bagged fertilizer works fast but does nothing for the soil itself, and extra washes away.',
    how: [
      'Poultry litter or composted manure from a nearby farm: ask for its analysis; roughly 55 lb of phosphate and 40 of potash a ton.',
      'Skip nitrogen for clover, peas and vetch: inoculate the seed and they make their own. Grow legumes in the mix so the next crop needs less.',
      'If you use bags, use only what the test asks for, at planting. Later tests should ask for less as the soil builds.',
    ],
    action: 'log_fertilized',
    boardText: needs ? `Feed ${name}: about ${tons(litterTons)} tons of poultry litter or compost${plan ? ` (or ${plan.bags} bags of ${plan.blend})` : ''}` : `Feed ${name}`,
  });

  // 4. Ground prep, without tilling or spraying.
  const planted = plantings(area)[0] ?? null;
  const rotation = rotationOf(area, now);
  const perennial = rotation.lastCrops.find((c) => c.perennial) && rotation.standYears !== null && rotation.standYears < 3;
  steps.push({
    id: 'prep',
    title: 'Get the ground ready without tilling or spraying',
    state: perennial || planted ? 'done' : tested ? 'now' : 'later',
    status: perennial
      ? 'A clover stand is growing: keep it, no prep needed.'
      : planted
        ? 'Something is planted; follow it with the next crop (see Rotation) instead of tilling.'
        : 'Knock down what\'s there and plant into it, instead of disking or spraying.',
    why: 'Tilling burns up organic matter and wakes weed seeds; herbicides set back the soil life. Untilled, covered ground holds water and builds richer soil every year.',
    how: [
      'Throw and mow: broadcast seed into the standing growth just before rain, then mow it down on top as a mulch. The go-to for fall blends.',
      'Sod or a weedy plot: mow short, then smother it with a thick summer crop (buckwheat, cowpeas or sunn hemp) and plant the fall blend into that.',
      'Small plots: lay a heavy tarp over the mowed ground for 3 to 4 weeks in summer; it kills what\'s under it.',
      'Roll or crimp cereal rye when it flowers (shedding pollen, mid to late May): it dies flat into a mulch mat to plant into.',
      'Spraying is a last resort, for a plot overrun by perennial grass that smothering hasn\'t beaten.',
    ],
    action: 'board',
    boardText: `Prep ${name} without tilling: mow, then smother or throw and mow`,
  });

  // 5. Plant: a mix for the goal, or soil builders first.
  const fits = suggestCrops(area, sun, now, opts).filter((s) => s.crop.group !== 'screen' && s.timing !== 'later' && s.score < 40);
  const builders = fits.filter((s) => s.builder);
  const mix = pickMix(fits);
  const builderMix = report?.needsBuilding ? pickMix(builders.length ? builders : fits) : null;
  steps.push({
    id: 'plant',
    title: report?.needsBuilding ? 'Plant soil builders first' : 'Plant a mix',
    state: perennial ? 'done' : !tested ? 'later' : (builderMix ?? mix) ? 'now' : 'later',
    status: perennial
      ? 'The clover stand is the planting; overseed thin spots.'
      : builderMix
        ? `This season, soil builders: ${builderMix.text} (${builderMix.when}). Your target crops once the soil is fixed: see What to plant here.`
        : mix
          ? `${mix.when}: ${mix.text}`
          : acid && !limedSince
            ? 'Lime first: on this acid soil most crops fail. See This year for when to plant.'
            : 'Nothing that suits it is in its planting window in the next 3 months; see This year.',
    why: report?.needsBuilding
      ? 'On poor soil, tough cover crops grow anyway and leave roots, organic matter and nitrogen behind, so the target crop takes next time.'
      : 'Several crops together cover each other\'s weak spots: grains hold the soil and give cover, legumes add nitrogen, brassicas break up hardpan. Deer get food for longer.',
    how: [
      'Inoculate legume seed (clover, peas, beans, vetch) so it makes its own nitrogen.',
      'Plant just before a rain; cover small seed lightly (a cultipacker or mowing on top is enough).',
      'Use the What to plant here list below: every crop is checked against the soil, the plot and your goal.',
    ],
    action: 'log_planted',
    boardText: (builderMix ?? mix) ? `Plant ${name} (${(builderMix ?? mix)!.when}): ${(builderMix ?? mix)!.text}` : `Plant ${name}`,
  });

  // 6. Keep it growing.
  steps.push({
    id: 'keep',
    title: 'Keep it growing',
    state: planted ? 'now' : 'later',
    status: planted ? `${planted.what ?? 'Planted'}: mow, watch the browse cage, and keep something growing year round.` : 'After planting.',
    why: 'Living roots in the ground all year feed the soil, and a plot that\'s never bare stays ahead of weeds.',
    how: [
      'Clover: mow to 6 to 8 inches before grass and weeds go to seed, never in drought. Mowing beats spraying for keeping grass back.',
      'Put a browse cage in to see how hard deer are using it.',
      `Retest the soil every ${RETEST_YEARS} years.`,
    ],
    action: 'board',
  });

  // 7. Soil health check, yearly.
  const lastCheck = healthChecks(area)[0] ?? null;
  const checkedThisYear = lastCheck !== null && age(lastCheck.date, now) < 1;
  steps.push({
    id: 'health',
    title: 'Soil health check (yearly)',
    state: checkedThisYear ? 'done' : planted || tested ? 'now' : 'later',
    status: checkedThisYear
      ? `Checked ${new Date(`${lastCheck!.date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}. See Soil over time.`
      : 'Three quick field checks once a year show whether the soil is coming alive.',
    why: 'A lab test measures chemistry; these show the soil life that regenerative practice builds: crumbly soil, water soaking in, earthworms.',
    how: [
      'Slake test: drop a dry, golf-ball clump of plot soil in a clear jar of water. Healthy soil holds together; worn-out soil falls apart in seconds.',
      'Infiltration: push a coffee can with both ends cut off 3 inches into the ground, pour in an inch of water and time it. Under 10 minutes is good; over 30 is poor.',
      'Earthworms: dig out a shovelful about a foot square and a foot deep and count them. Ten or more is healthy.',
      'Best in spring when the soil is moist. Log it in Soil over time.',
    ],
    action: 'health',
  });
  return steps;
}

// A mix from the best fits: a grain, a legume and a brassica when they're there.
function pickMix(fits: ReturnType<typeof suggestCrops>): { when: string; text: string } | null {
  if (!fits.length) return null;
  const pick = (group: string) => fits.find((s) => s.crop.group === group);
  const parts = [pick('cereal'), pick('legume') ?? pick('warm_legume'), pick('brassica')].filter((s): s is NonNullable<typeof s> => !!s);
  const chosen = parts.length ? parts : [fits[0]];
  const when = chosen[0].timing === 'now' ? `Now (${chosen[0].window})` : chosen[0].window;
  return { when, text: chosen.map((s) => s.crop.name.toLowerCase()).join(' + ') };
}

// ---------- The year ----------

export interface YearTask {
  months: [number, number];
  work: ScheduleWork;
  title: string;
  detail: string;
  // The schedule detail when added (what to plant), or null.
  scheduleDetail: string | null;
}

// A year for the plot, shaped by its goal, ground, equipment and soil: a clover
// stand is kept and fed; a new or worn-out plot gets a soil-building year; other
// plots run a no-till rotation that keeps something growing every month.
export function yearPlan(area: MapArea, now = Date.now(), opts: PlanOptions = {}): YearTask[] {
  const acres = acresOf(area.geometry);
  const rotation = rotationOf(area, now);
  const stand = rotation.lastCrops.find((c) => c.perennial);
  const young = stand && rotation.standYears !== null && rotation.standYears < 3;
  const test = currentTest(area, now);
  const report = soilReport(test);
  const lime = test ? limeFor(test, acres) : null;
  const limedSince = test ? loggedSince(area, 'limed', test.date) : false;
  const brassicaLast = rotation.lastCrops.some((c) => c.group === 'brassica');
  const goal = goalOf(area, opts.nearStand);
  const wet = goal.ground === 'wet';
  const broadcast = goal.equipment !== 'drill';
  const lastCheck = healthChecks(area)[0] ?? null;
  const tasks: YearTask[] = [];

  if (!test) tasks.push({ months: [2, 3], work: 'soil_test', title: 'Soil test', detail: '10 to 15 cores, 4 to 6 in deep; the report card guides everything else.', scheduleDetail: null });
  if (lime && !limedSince) tasks.push({ months: [9, 10], work: 'lime', title: 'Spread lime', detail: `About ${formatNumber(lime.tons)} tons, months ahead of the next planting.`, scheduleDetail: null });
  if (!lastCheck || age(lastCheck.date, now) >= 1) {
    tasks.push({ months: [4, 5], work: 'other', title: 'Soil health check', detail: 'Slake test, infiltration and an earthworm count while the soil is moist.', scheduleDetail: 'Soil health check' });
  }

  // The fall blend, by the goal and what was planted last.
  const lateHunt = goal.purpose === 'hunting' && goal.season === 'late';
  const earlyHunt = goal.purpose === 'hunting' && goal.season === 'early';
  const brassicaPart = brassicaLast || wet ? (wet ? 'balansa clover' : 'winter peas') : lateHunt ? 'turnips and rape' : 'radish or turnips';
  const fallMix = earlyHunt
    ? `oats + winter peas + crimson clover${brassicaLast ? '' : ' + a little rape'}`
    : `cereal rye + ${wet ? 'alsike clover' : 'crimson clover'} + ${brassicaPart}`;
  const summer = acres < SMALL_PLOT_ACRES
    ? 'buckwheat (soil builder; small plots lose beans to deer)'
    : broadcast
      ? 'lablab or cowpeas (broadcast, browse-tough)'
      : 'soybeans, cowpeas or lablab';

  if (young) {
    const name = stand!.name.toLowerCase();
    tasks.push(
      { months: [2, 3], work: 'plant', title: 'Frost-seed thin spots', detail: `Broadcast ${name} on frozen ground; freeze and thaw works it in.`, scheduleDetail: 'clover (frost seed)' },
      { months: [4, 5], work: 'mow', title: 'Mow before seed heads', detail: 'Mow to 6 to 8 inches when grass and weeds start heading. Mowing on time keeps grass back without spraying.', scheduleDetail: null },
      { months: [6, 7], work: 'mow', title: 'Mow again if weeds top it', detail: 'Never in drought; tall clover shades the soil.', scheduleDetail: null },
      { months: [8, 9], work: 'plant', title: 'Overseed a grain into it', detail: `Broadcast ${goal.season === 'early' ? 'oats' : 'cereal rye or wheat'} into the clover for fall and winter green; no tilling.`, scheduleDetail: 'grain (overseed)' },
      { months: [10, 12], work: 'other', title: 'Check the browse cage', detail: 'How hard deer use it through the season.', scheduleDetail: 'Check the browse cage' },
    );
  } else if (!rotation.last || report?.needsBuilding) {
    // A new plot, or a worn-out one: smother the sod and build the soil, no tilling.
    tasks.push(
      { months: [4, 5], work: 'mow', title: 'Mow the sod or weeds short', detail: 'Mow, then smother it with the summer crop (or a tarp on a small plot).', scheduleDetail: null },
      { months: [5, 6], work: 'plant', title: 'Plant a summer soil builder', detail: `${acres < SMALL_PLOT_ACRES ? 'Buckwheat' : 'Sunn hemp, cowpeas or buckwheat'} shades out the sod, feeds the soil and loosens it, with no tilling or spraying.`, scheduleDetail: acres < SMALL_PLOT_ACRES ? 'buckwheat (soil builder)' : 'sunn hemp or cowpeas (soil builder)' },
      { months: [8, 9], work: 'plant', title: 'Throw and mow the first fall blend', detail: test?.ph != null && test.ph < 5.8 ? 'Broadcast cereal rye into the summer crop just before rain, then mow it down on top; rye grows on acid soil. Add crimson clover and radish once lime raises the pH.' : 'Broadcast cereal rye + crimson clover + radish into the summer crop just before rain, then mow it down on top. Rye and radish build soil; the clover adds nitrogen.', scheduleDetail: test?.ph != null && test.ph < 5.8 ? 'cereal rye (acid soil)' : 'cereal rye + crimson clover + radish' },
      { months: [10, 12], work: 'other', title: 'Leave it standing over winter', detail: 'Living roots and cover through winter; retest next year and move to your target crops.', scheduleDetail: 'Leave standing, check the browse cage' },
    );
  } else {
    tasks.push(
      { months: [2, 3], work: 'plant', title: 'Frost-seed clover into the grain', detail: `Broadcast ${wet ? 'alsike and ladino' : 'ladino'} clover into last fall's grain on frozen ground; it takes over as the grain finishes.`, scheduleDetail: 'clover (frost seed into grain)' },
      { months: [5, 5], work: 'mow', title: 'Roll or crimp the rye when it flowers', detail: 'When it sheds pollen (mid to late May) it dies flat into a mulch mat that smothers weeds; earlier, it stands back up.', scheduleDetail: null },
      { months: [5, 6], work: 'plant', title: 'Plant a summer crop into the mulch', detail: `No-till ${summer} into the rolled rye.`, scheduleDetail: summer },
      { months: [8, 9], work: 'plant', title: 'Throw and mow the fall blend', detail: `Broadcast ${fallMix} into the summer crop just before rain, then mow it down on top.`, scheduleDetail: fallMix },
      { months: [10, 12], work: 'other', title: 'Leave it standing over winter', detail: 'No mowing or tilling: living roots and cover through winter. Check the browse cage.', scheduleDetail: 'Leave standing, check the browse cage' },
    );
  }
  return tasks.sort((a, b) => a.months[0] - b.months[0]);
}

// Year plan tasks as work schedules, leaving out ones the plot already has.
export function scheduleFromPlan(area: MapArea, tasks: YearTask[]): WorkSchedule[] {
  const have = (area.schedules ?? []).filter((s) => !s.deletedAt);
  const now = new Date().toISOString();
  return tasks
    .filter((t) => !have.some((s) => s.work === t.work && s.startMonth === t.months[0] && (s.detail ?? null) === (t.scheduleDetail ?? null)))
    .map((t) => ({
      id: crypto.randomUUID(),
      work: t.work,
      detail: t.work === 'other' ? t.scheduleDetail ?? t.title : t.scheduleDetail,
      everyYears: t.work === 'soil_test' ? RETEST_YEARS : 1,
      startMonth: t.months[0],
      endMonth: t.months[1],
      lastDone: null,
      handledSeason: null,
      createdAt: now,
      deletedAt: null,
    }));
}

export const SOIL_HEALTH: { title: string; text: string }[] = [
  { title: 'Disturb it as little as possible', text: 'No disking, and as little spraying as you can: plant into mowed, rolled or smothered growth. Tillage burns organic matter; herbicides set back soil life.' },
  { title: 'Keep the soil covered', text: 'Mulch from the last crop shades out weeds, holds water and keeps the soil cool.' },
  { title: 'Keep living roots in it', text: 'Something growing every month feeds the soil life that builds fertility: rye in winter, clover and summer crops after.' },
  { title: 'Grow a mix', text: 'Grains, legumes and brassicas together: more food for deer for longer, and each does a different job underground.' },
  { title: 'Let animals work it', text: 'Deer browsing and droppings are part of the cycle; a browse cage shows if there are more deer than the plot can carry.' },
];
