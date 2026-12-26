import { describe, expect, it } from 'vitest';

import { cutOut, fitInside, sticksOut } from '@/lib/fitInside';
import { edgesFacing, followDrawn, followReshaped, matchStretch, removeSpikes } from '@/lib/snap';
import { M, P, ring } from '@/test/helpers';

const property = ring([0, 0], [1000, 0], [1000, 1000], [0, 1000]);

describe('Fit to property line', () => {
  it('cuts a shape back to the property line', () => {
    const shape = ring([800, 200], [1400, 200], [1400, 600], [800, 600]);
    expect(sticksOut(shape, property)).toBe(true);
    const fit = fitInside(shape, property).map(M);
    expect(Math.max(...fit.map((p) => p[0]))).toBe(1000);
    expect(Math.min(...fit.map((p) => p[0]))).toBe(800);
  });

  it('leaves a shape already inside alone', () => {
    const shape = ring([100, 100], [300, 100], [300, 300]);
    expect(fitInside(shape, property)).toBe(shape);
  });

  it('works when a corner already sits on the line', () => {
    const shape = ring([1000, 200], [1400, 200], [1400, 600], [1000, 600], [800, 400]);
    const fit = fitInside(shape, property).map(M);
    expect(Math.max(...fit.map((p) => p[0]))).toBe(1000);
  });
});

describe('Make them fit around it (cut out)', () => {
  const plot = ring([400, 400], [600, 400], [600, 600], [400, 600]);

  it('gives a shape the plot sits inside a hole', () => {
    const field = { type: 'Polygon' as const, coordinates: [ring([0, 0], [1000, 0], [1000, 1000], [0, 1000])] };
    const cut = cutOut(field, plot)!;
    expect(cut.coordinates).toHaveLength(2);
    expect(cutOut(cut, plot)).toBeNull();
  });

  it('notches a shape that overlaps part of it, and a second cut changes nothing', () => {
    const timber = { type: 'Polygon' as const, coordinates: [ring([500, 300], [1200, 300], [1200, 700], [500, 700])] };
    const cut = cutOut(timber, plot)!;
    const pts = cut.coordinates[0].map(M);
    expect(pts).toContainEqual([600, 400]);
    expect(pts).toContainEqual([600, 600]);
    expect(cutOut(cut, plot)).toBeNull();
  });

  it('leaves shapes that don\'t touch, or sit inside the plot', () => {
    const far = { type: 'Polygon' as const, coordinates: [ring([2000, 2000], [2100, 2000], [2100, 2100])] };
    const inner = { type: 'Polygon' as const, coordinates: [ring([450, 450], [550, 450], [550, 550])] };
    expect(cutOut(far, plot)).toBeNull();
    expect(cutOut(inner, plot)).toBeNull();
  });
});

describe('Line up part of an edge', () => {
  const neighbor = ring([125, 0], [300, 0], [300, 200], [122, 200], [130, 150], [118, 100], [128, 50]);
  const ours = [P(0, 0), P(100, 10), P(105, 190), P(0, 200)];

  it('swaps the stretch between two corners for the neighbor\'s edge', () => {
    const result = matchStretch(ours, 1, 2, [neighbor])!;
    const pts = result.ring.map(M);
    expect(pts).toContainEqual([128, 50]);
    expect(pts).toContainEqual([118, 100]);
    expect(pts).toContainEqual([130, 150]);
    // The other side of the shape doesn't move.
    expect(pts).toContainEqual([0, 0]);
    expect(pts).toContainEqual([0, 200]);
  });

  it('gives the same result whichever corner is picked first', () => {
    const a = matchStretch(ours, 1, 2, [neighbor])!.ring.map(M).sort();
    const b = matchStretch(ours, 2, 1, [neighbor])!.ring.map(M).sort();
    expect(a).toEqual(b);
  });

  it('refuses a neighbor too far away', () => {
    const far = ring([2000, 0], [2200, 0], [2200, 200], [2000, 200]);
    expect(matchStretch(ours, 1, 2, [far])).toBeNull();
  });

  it('removes a spike where the outline doubles back', () => {
    const spiky = [P(0, 0), P(100, 0), P(150, 0), P(100.5, 0.5), P(100, 100), P(0, 100)];
    expect(removeSpikes(spiky).length).toBeLessThan(spiky.length);
  });
});

describe('Edges close to the property line', () => {
  // Timber with an opening whose bottom edge stops 4 m short of the property line.
  const opening = ring([400, 4], [600, 4], [600, 200], [400, 200]);
  const timber = { type: 'Polygon' as const, coordinates: [property, opening] };
  const bent = ring([0, 0], [500, -10], [1000, 0], [1000, 1000], [0, 1000]);

  it('keeps reshaped corners where they were put', () => {
    expect(followReshaped(opening, [property])).toBe(opening);
    // One end on the line, the other just off it.
    const half = ring([400, 0], [600, 4], [600, 200], [400, 200]);
    expect(followReshaped(half, [property])).toBe(half);
  });

  it('still follows bends between two corners on the line', () => {
    const shape = ring([0, 0], [1000, 0], [1000, 200], [0, 200]);
    expect(followReshaped(shape, [bent]).map(M)).toContainEqual([500, -10]);
  });

  it('a new shape follows the line, but not where it was drawn along a neighbor', () => {
    expect(followDrawn(opening, [property], [property, opening])).toBe(opening);
    expect(Math.min(...followDrawn(opening, [property], [property]).map((p) => M(p)[1]))).toBe(0);
  });

  it('lines a shape up with the opening it sits in', () => {
    const shape = ring([400, 0], [600, 0], [600, 200], [400, 200]).slice(0, -1);
    expect(edgesFacing(shape, timber)).toEqual([opening]);
    const lined = matchStretch(shape, 0, 1, edgesFacing(shape, timber))!.ring.map(M);
    expect(Math.min(...lined.map((p) => p[1]))).toBe(4);
    expect(edgesFacing(ring([1100, 0], [1200, 0], [1200, 100]), timber)).toHaveLength(2);
  });
});
