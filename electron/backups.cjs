// Backups of the hub's data: a dated copy of hub-data.json and the map images,
// made once a day while the hub runs (and on demand), kept in
// Documents\Hunting Hub\Backups or a folder the person picks (a USB drive,
// a second drive). The last 14 are kept, plus the newest one of each month
// for a year. Trail camera photos are not included (they're far too big);
// the photo library folder can be copied to another drive by hand.
const fs = require('node:fs/promises');
const path = require('node:path');

const KEEP_RECENT = 14;
const KEEP_MONTHS = 12;
const DAY_MS = 24 * 60 * 60 * 1000;
// Backup folder names: 2026-12-06_0930, or with -before-restore / -manual.
const NAME = /^(\d{4}-\d{2}-\d{2})_(\d{4})(-[a-z-]+)?$/;

function createBackups({ dataDir, dataFile }) {
  const settingsFile = () => path.join(dataDir(), 'backup-settings.json');

  async function settings() {
    try {
      return JSON.parse(await fs.readFile(settingsFile(), 'utf8'));
    } catch {
      return {};
    }
  }

  async function folder() {
    const s = await settings();
    return s.folder || path.join(dataDir(), 'Backups');
  }

  async function setFolder(dir) {
    if (dir !== null && (typeof dir !== 'string' || !path.isAbsolute(dir))) throw new Error('Pick a full folder path');
    const s = await settings();
    await fs.mkdir(dataDir(), { recursive: true });
    await fs.writeFile(settingsFile(), JSON.stringify({ ...s, folder: dir }, null, 2), 'utf8');
    return folder();
  }

  const stampOf = (date) => {
    const p = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}`;
  };

  async function copyDir(from, to) {
    await fs.mkdir(to, { recursive: true });
    for (const entry of await fs.readdir(from, { withFileTypes: true }).catch(() => [])) {
      const a = path.join(from, entry.name);
      const b = path.join(to, entry.name);
      if (entry.isDirectory()) await copyDir(a, b);
      else if (entry.isFile()) await fs.copyFile(a, b);
    }
  }

  // Counts of what a backup holds, to show in the list.
  function summarize(json) {
    try {
      const d = JSON.parse(json);
      const live = (list) => (Array.isArray(list) ? list.filter((r) => !r.deletedAt).length : 0);
      return { stands: live((d.markers || []).filter((m) => ['stand', 'blind', 'platform'].includes(m.type))), areas: live(d.areas), hunts: live(d.reports), photos: live(d.photos) };
    } catch {
      return null;
    }
  }

  async function list() {
    const dir = await folder();
    const names = (await fs.readdir(dir, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && NAME.test(e.name)).map((e) => e.name);
    const out = [];
    for (const name of names.sort().reverse()) {
      const file = path.join(dir, name, 'hub-data.json');
      const stat = await fs.stat(file).catch(() => null);
      if (!stat) continue;
      const m = NAME.exec(name);
      const at = new Date(`${m[1]}T${m[2].slice(0, 2)}:${m[2].slice(2)}:00`);
      out.push({ name, at: at.toISOString(), bytes: stat.size, kind: (m[3] || '').slice(1) || 'daily', counts: summarize(await fs.readFile(file, 'utf8')) });
    }
    return out;
  }

  // Keeps the newest KEEP_RECENT, plus the newest of each of the last KEEP_MONTHS
  // months, plus every before-restore copy from the last month.
  async function prune() {
    const dir = await folder();
    const all = await list();
    const keep = new Set(all.slice(0, KEEP_RECENT).map((b) => b.name));
    const months = new Set();
    for (const b of all) {
      const month = b.name.slice(0, 7);
      if (months.size < KEEP_MONTHS && !months.has(month)) {
        months.add(month);
        keep.add(b.name);
      }
      if (b.kind === 'before-restore' && Date.now() - Date.parse(b.at) < 31 * DAY_MS) keep.add(b.name);
    }
    for (const b of all) if (!keep.has(b.name)) await fs.rm(path.join(dir, b.name), { recursive: true, force: true });
  }

  async function backupNow(kind = 'manual') {
    const json = await fs.readFile(dataFile(), 'utf8').catch(() => null);
    if (json === null) return null;
    const dir = await folder();
    const name = `${stampOf(new Date())}${kind === 'daily' ? '' : `-${kind}`}`;
    const target = path.join(dir, name);
    await fs.mkdir(target, { recursive: true });
    await fs.writeFile(path.join(target, 'hub-data.json'), json, 'utf8');
    await copyDir(path.join(dataDir(), 'images'), path.join(target, 'images'));
    await prune();
    return name;
  }

  // A daily backup when the newest is more than a day old.
  async function dailyIfDue() {
    const newest = (await list())[0];
    if (newest && Date.now() - Date.parse(newest.at) < DAY_MS) return null;
    return backupNow('daily');
  }

  // Puts a backup's data and images back. The current data is backed up first,
  // so a restore can itself be undone.
  async function restore(name) {
    if (typeof name !== 'string' || !NAME.test(name)) throw new Error('Not a backup');
    const source = path.join(await folder(), name);
    const json = await fs.readFile(path.join(source, 'hub-data.json'), 'utf8');
    JSON.parse(json);
    await backupNow('before-restore');
    const file = dataFile();
    await fs.writeFile(`${file}.tmp`, json, 'utf8');
    await fs.rename(`${file}.tmp`, file);
    const images = path.join(source, 'images');
    if (await fs.stat(images).catch(() => null)) await copyDir(images, path.join(dataDir(), 'images'));
    return true;
  }

  return { folder, setFolder, list, backupNow, dailyIfDue, restore };
}

module.exports = { createBackups };
