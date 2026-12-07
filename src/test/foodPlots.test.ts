import { describe, expect, it } from 'vitest';

import { CROPS, cropsIn, plantingWarnings, rotationOf, soilReport, suggestCrops } from '@/lib/foodPlots';
import { plotSteps, yearPlan } from '@/lib/plotPlan';
import { area, soilTest } from '@/test/helpers';
import type { PlotEntry } from '@/types/models';

const AUG_10 = Date.parse('2026-08-10T12:00:00');
const entry = (action: PlotEntry['action'], what: string | null, date: string): PlotEntry => ({ id: action + date, action, what, date, notes: null, createdAt: date, deletedAt: null });
// About 100 m square (2.5 acres), and a small 0.4 acre plot.
const big = (extra = {}) => area('big', [[0, 0], [100, 0], [100, 100], [0, 100]], extra);
const small = (extra = {}) => area('small', [[0, 0], [40, 0], [40, 40], [0, 40]], extra);

describe('Crops', () => {
  it('has the full list, each with windows and a seeding rate', () => {
    expect(CROPS.length).toBeGreaterThanOrEqual(37);
    for (const c of CROPS) {
      expect(c.windows.length).toBeGreaterThan(0);
      expect(c.rate).toBeGreaterThan(0);
    }
  });

  it('reads plantings from the plot log without mixing up names', () => {
    expect(cropsIn('Buckwheat').map((c) => c.id)).toEqual(['buckwheat']);
    expect(cropsIn('Egyptian wheat').map((c) => c.id)).toEqual(['egyptian_wheat']);
    expect(cropsIn('Winter wheat').map((c) => c.id)).toEqual(['wheat']);
    expect(cropsIn('Red clover').map((c) => c.id)).toEqual(['red_clover']);
    expect(cropsIn('Alsike clover').map((c) => c.id)).toEqual(['alsike_clover']);
    expect(cropsIn('Annual ryegrass').map((c) => c.id)).toEqual([]);
    expect(cropsIn('Turnips and radishes').map((c) => c.id).sort()).toEqual(['radishes', 'turnips']);
  });

  it('warns about annual ryegrass and sericea', () => {
    expect(plantingWarnings('Annual ryegrass')).toHaveLength(1);
    expect(plantingWarnings('Sericea lespedeza')).toHaveLength(1);
    expect(plantingWarnings('Cereal rye')).toHaveLength(0);
  });
});

describe('Soil report card', () => {
  it('rates each number and names the biggest problem', () => {
    const r = soilReport(soilTest({ ph: 5.4, p: 15, k: 210, om: 1.8, cec: 6 }))!;
    expect(r.rows.find((x) => x.key === 'ph')!.rating).toBe('low');
    expect(r.rows.find((x) => x.key === 'k')!.rating).toBe('fair');
    expect(r.limiting!.key).toBe('ph');
    expect(r.needsBuilding).toBe(true);
    expect(r.sandy).toBe(true);
  });

  it('reads ppm as twice the pounds', () => {
    const r = soilReport(soilTest({ units: 'ppm', p: 15, k: 100 }))!;
    expect(r.rows.find((x) => x.key === 'p')!.value).toBe('30 lb/ac');
    expect(r.lowK).toBe(false);
  });
});

describe('What to plant', () => {
  it('only recommends crops that grow on very acid soil as soil builders', () => {
    const plot = small({ soilTests: [soilTest({ ph: 5.4, p: 15, om: 1.8, cec: 6 })] });
    const builders = suggestCrops(plot, 'partial', AUG_10).filter((s) => s.builder);
    for (const s of builders) expect(s.crop.phMin).toBeLessThanOrEqual(5.4);
  });

  it('flags brassicas planted two years running', () => {
    const plot = big({ log: [entry('planted', 'Turnips', '2025-08-15')] });
    const turnips = suggestCrops(plot, 'full', AUG_10).find((s) => s.crop.id === 'turnips')!;
    expect(turnips.checks.some((c) => c.tone === 'bad' && /Brassicas were planted here last/.test(c.text))).toBe(true);
  });

  it('marks crops that fail in wet ground, and drill crops with only a broadcast spreader', () => {
    const plot = big({ goal: { ground: 'wet', equipment: 'broadcast' } });
    const all = suggestCrops(plot, 'full', AUG_10);
    expect(all.find((s) => s.crop.id === 'alfalfa')!.checks.some((c) => c.tone === 'bad' && /wet/.test(c.text))).toBe(true);
    expect(all.find((s) => s.crop.id === 'soybeans')!.checks.some((c) => c.tone === 'bad' && /drill/.test(c.text))).toBe(true);
  });

  it('guesses a hunting plot when a stand is close', () => {
    const oats = suggestCrops(big(), 'full', AUG_10, { nearStand: true }).find((s) => s.crop.id === 'oats')!;
    expect(oats.checks.some((c) => /hunting plot/.test(c.text))).toBe(true);
  });

  it('gives a clover stand a nitrogen credit and says when it needs renovating', () => {
    const plot = big({ log: [entry('planted', 'Ladino clover', '2022-09-01')] });
    const r = rotationOf(plot, AUG_10);
    expect(r.advice.join(' ')).toMatch(/years ago/);
  });
});

describe('The plan', () => {
  it('starts with a soil test, then moves on as work is logged', () => {
    const fresh = big();
    expect(plotSteps(fresh, 'full', AUG_10)[0]).toMatchObject({ id: 'test', state: 'now' });

    const tested = big({ soilTests: [soilTest({ ph: 5.6, lime: 2, pLbs: 60, kLbs: 80 })] });
    const steps = plotSteps(tested, 'full', AUG_10);
    expect(steps.find((s) => s.id === 'test')!.state).toBe('done');
    expect(steps.find((s) => s.id === 'lime')!.state).toBe('now');

    const limed = { ...tested, log: [entry('limed', null, '2026-07-01')] };
    expect(plotSteps(limed, 'full', AUG_10).find((s) => s.id === 'lime')!.state).toBe('done');
  });

  it('gives a new plot a soil-building year and a clover stand its own year', () => {
    expect(yearPlan(big(), AUG_10).map((t) => t.title)).toContain('Plant a summer soil builder');
    const clover = big({ soilTests: [soilTest({})], log: [entry('planted', 'Ladino clover', '2025-09-01')] });
    expect(yearPlan(clover, AUG_10).map((t) => t.title)).toContain('Frost-seed thin spots');
  });

  it('crimps rye when it flowers, not at heading', () => {
    const rotated = big({ soilTests: [soilTest({})], log: [entry('planted', 'Cereal rye and crimson clover', '2025-09-10')] });
    expect(yearPlan(rotated, AUG_10).some((t) => /flowers/.test(t.title))).toBe(true);
  });
});
