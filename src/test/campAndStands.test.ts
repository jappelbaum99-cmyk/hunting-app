import { createRequire } from 'node:module';
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { CampStand } from '@/lib/camp';
import { rateStand } from '@/lib/standRating';
import { standsToPublish } from '@/data/useHubCamp';
import { area, LAT, LNG, marker } from '@/test/helpers';
import type { ForecastHour } from '@/lib/weather';

const stand = (id: string, updatedAt: string, extra: Partial<CampStand> = {}): CampStand => ({ id, name: id, lat: LAT, lng: LNG, goodWinds: ['N'], place: null, updatedAt, deletedAt: null, ...extra });
const NOW = '2026-12-06T12:00:00.000Z';

describe('Stands to the phones (camp sync)', () => {
  it('sends new and changed stands only', () => {
    const published = new Map([['a', stand('a', '2026-11-01')]]);
    expect(standsToPublish([stand('a', '2026-11-01'), stand('b', '2026-11-02')], published, false, NOW).map((s) => s.id)).toEqual(['b']);
  });

  it('sends again a stand the camp holds as deleted under a newer time, stamped now', () => {
    const published = new Map([['road', stand('road', '2026-11-20', { deletedAt: '2026-11-20' })]]);
    const out = standsToPublish([stand('road', '2026-11-07')], published, false, NOW);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: 'road', deletedAt: null, updatedAt: NOW });
  });

  it('sends nothing more once the camp matches', () => {
    const published = new Map([['road', stand('road', NOW)]]);
    expect(standsToPublish([stand('road', '2026-11-07')], published, false, NOW)).toEqual([]);
  });

  it('clears a stand the hub no longer has only when no partners share the camp', () => {
    const published = new Map([['gone', stand('gone', '2026-11-01')]]);
    expect(standsToPublish([], published, false, NOW)[0]).toMatchObject({ id: 'gone', deletedAt: NOW });
    expect(standsToPublish([], published, true, NOW)).toEqual([]);
  });
});

describe('Stand ratings', () => {
  const hour = (fromDeg: number, mph: number, gust = mph): ForecastHour =>
    ({ time: 0, tempF: 40, windMph: mph, gustMph: gust, windFromDeg: fromDeg, precipChance: 0, precipIn: 0, humidity: 60, cloudCover: 0, pressureHpa: 1015 }) as ForecastHour;
  const s = marker('s', 'stand', LNG, LAT, { goodWinds: ['N', 'NW'] });

  it('rates by the stand\'s good winds', () => {
    expect(rateStand(s, hour(0, 8)).rating).toBe('good');
    expect(rateStand(s, hour(45, 8)).rating).toBe('ok');
    expect(rateStand(s, hour(180, 8)).rating).toBe('bad');
  });

  it('marks light wind as only maybe, and scent into bedding as bad', () => {
    expect(rateStand(s, hour(0, 2)).rating).toBe('ok');
    // A north wind carries scent south, onto a bedding area just south of the stand.
    const bedding = area('bed', [[-50, -150], [50, -150], [50, -20], [-50, -20]], { type: 'bedding' });
    expect(rateStand(s, hour(0, 8), [bedding]).rating).toBe('bad');
  });
});

describe('Backups', () => {
  const require = createRequire(import.meta.url);
  const { createBackups } = require('../../electron/backups.cjs') as { createBackups(o: { dataDir(): string; dataFile(): string }): any };

  it('backs up, restores (keeping a copy first) and trims old ones', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'hub-backup-'));
    const file = path.join(dir, 'hub-data.json');
    await mkdir(path.join(dir, 'images'));
    await writeFile(file, JSON.stringify({ markers: [{ type: 'stand' }], areas: [{}], reports: [], photos: [] }));
    const b = createBackups({ dataDir: () => dir, dataFile: () => file });

    const name = await b.backupNow('manual');
    expect((await b.list())[0]).toMatchObject({ name, counts: { stands: 1, areas: 1 } });

    await writeFile(file, JSON.stringify({ markers: [], areas: [], reports: [], photos: [] }));
    await b.restore(name);
    expect(JSON.parse(await readFile(file, 'utf8')).markers).toHaveLength(1);
    expect((await b.list()).some((x: { kind: string }) => x.kind === 'before-restore')).toBe(true);

    const folder = await b.folder();
    for (let i = 1; i <= 20; i++) {
      const day = `2025-${String((i % 12) + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}_0100`;
      await mkdir(path.join(folder, day), { recursive: true });
      await writeFile(path.join(folder, day, 'hub-data.json'), '{}');
    }
    await b.backupNow('manual');
    expect((await b.list()).length).toBeLessThanOrEqual(14 + 12 + 1);
  });
});
