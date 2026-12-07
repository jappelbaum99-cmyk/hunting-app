import { useEffect, useState } from 'react';

import type { BackupInfo } from '@/data/storage';

// Settings › Backups: where they go, the list, Back up now and Restore.
export function BackupSettings() {
  const [list, setList] = useState<BackupInfo[] | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const refresh = () => {
    void window.hub?.listBackups().then(setList);
    void window.hub?.backupFolder().then(setFolder);
  };
  useEffect(refresh, []);
  if (!window.hub?.listBackups) return null;

  const when = (b: BackupInfo) => new Date(b.at).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const shown = showAll ? (list ?? []) : (list ?? []).slice(0, 6);
  const newest = list?.[0];
  const stale = !newest || Date.now() - Date.parse(newest.at) > 2 * 24 * 60 * 60 * 1000;

  return (
    <section className="sidebar-section backups">
      <h2>Backups</h2>
      <p className="hint">
        Once a day the hub copies its data (every stand, area, hunt, plot, tag and setting) and the map images. The last 14 are kept, plus one a month for a year.
        Trail camera photos aren&apos;t included; copy the photo folder to another drive now and then.
      </p>
      <p className={`backup-status${stale ? ' stale' : ''}`}>
        {list === null ? 'Looking…' : newest ? `Last backup: ${when(newest)}` : 'No backups yet.'}
      </p>
      <div className="backup-folder">
        <span className="muted">Kept in</span>
        <code title={folder ?? ''}>{folder ?? '…'}</code>
      </div>
      <div className="phone-buttons">
        <button
          className="primary"
          disabled={busy !== null}
          onClick={() => {
            setBusy('Backing up…');
            void window.hub!
              .backupNow()
              .then(() => refresh())
              .finally(() => setBusy(null));
          }}
        >
          {busy ?? 'Back up now'}
        </button>
        <button onClick={() => void window.hub!.openBackupFolder()}>Open folder</button>
        <button onClick={() => void window.hub!.pickBackupFolder().then((dir) => dir && refresh())} title="A USB drive or second drive is safest: a backup on the same drive is lost if the drive dies">
          Change folder
        </button>
      </div>
      {list && list.length > 0 && (
        <ul className="backup-list">
          {shown.map((b) => (
            <li key={b.name}>
              <span className="backup-when">
                <strong>{when(b)}</strong>
                <span className="muted">
                  {b.kind === 'before-restore' ? 'Before a restore' : b.kind === 'manual' ? 'Backed up by hand' : 'Daily'}
                  {b.counts ? ` · ${b.counts.stands} hunting spots, ${b.counts.areas} areas, ${b.counts.hunts} hunts, ${b.counts.photos.toLocaleString()} photos` : ''}
                </span>
              </span>
              {asking === b.name ? (
                <span className="backup-ask">
                  <span>Put this back? Your current data is backed up first.</span>
                  <button
                    className="primary"
                    onClick={() => {
                      setAsking(null);
                      setBusy('Restoring…');
                      void window.hub!.restoreBackup(b.name).catch(() => setBusy(null));
                    }}
                  >
                    Restore
                  </button>
                  <button onClick={() => setAsking(null)}>Keep</button>
                </span>
              ) : (
                <button onClick={() => setAsking(b.name)}>Restore…</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {list && list.length > 6 && (
        <button className="link-button" onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Show fewer' : `Show all ${list.length}`}
        </button>
      )}
    </section>
  );
}
