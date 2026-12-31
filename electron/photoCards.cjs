// Finding camera cards plugged into the PC: a drive with a DCIM folder, which
// is where every trail camera and digital camera keeps its pictures.
const fs = require('node:fs/promises');
const path = require('node:path');

const DRIVES = 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((letter) => `${letter}:\\`);
// An empty card reader or a sleeping network drive shouldn't hold up the rest.
const WAIT_MS = 2500;

async function hasPictures(folder) {
  const entries = await fs.readdir(folder).catch(() => null);
  return entries !== null && entries.length > 0;
}

async function findCards(drives = DRIVES) {
  const found = await Promise.all(
    drives.map(async (drive) => {
      const folder = path.join(drive, 'DCIM');
      let timer;
      const slow = new Promise((resolve) => {
        timer = setTimeout(() => resolve(false), WAIT_MS);
      });
      const ok = await Promise.race([hasPictures(folder), slow]);
      clearTimeout(timer);
      return ok ? { dir: path.resolve(folder), name: path.parse(path.resolve(folder)).root.replace(/[\\/]+$/, '') } : null;
    }),
  );
  return found.filter(Boolean);
}

module.exports = { findCards };
