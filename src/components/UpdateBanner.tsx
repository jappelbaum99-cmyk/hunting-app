import { useCallback, useEffect, useState } from 'react';
import type { UpdateInfo, UpdateStatus } from '@/data/storage';

// How often a hub left open asks GitHub again.
const RECHECK_MS = 12 * 60 * 60 * 1000;

export interface Updater {
  info: UpdateInfo | null;
  status: UpdateStatus;
  check(): Promise<void>;
}

// Asks GitHub for the newest version when the hub opens (desktop only), then twice a day.
export function useUpdateCheck(): Updater {
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [status, setStatus] = useState<UpdateStatus>({ state: 'idle' });
  const check = useCallback(async () => {
    const next = await window.hub?.checkForUpdate();
    if (next) setInfo(next);
  }, []);
  useEffect(() => {
    if (!window.hub?.checkForUpdate) return;
    void check().catch(() => undefined);
    const timer = window.setInterval(() => void check().catch(() => undefined), RECHECK_MS);
    const stopListening = window.hub.onUpdateStatus(setStatus);
    return () => {
      window.clearInterval(timer);
      stopListening();
    };
  }, [check]);
  return { info, status, check };
}

// The next step for this update: download it, wait, restart, or try again.
function UpdateButtons({ status }: { status: UpdateStatus }) {
  switch (status.state) {
    case 'downloading':
      return null;
    case 'ready':
      return (
        <button className="primary" onClick={() => void window.hub?.installUpdate()}>
          Restart and update
        </button>
      );
    case 'error':
      return (
        <>
          <button className="primary" onClick={() => void window.hub?.downloadUpdate()}>
            Try again
          </button>
          <button onClick={() => void window.hub?.downloadUpdateInBrowser()}>Use the browser</button>
        </>
      );
    default:
      return (
        <button className="primary" onClick={() => void window.hub?.downloadUpdate()}>
          Download
        </button>
      );
  }
}

function statusText(status: UpdateStatus): string | null {
  if (status.state === 'downloading') return `Downloading, ${status.percent}%. You can keep working.`;
  if (status.state === 'ready') return 'Downloaded. It installs when you restart or next close the hub. Your maps and photos stay put.';
  if (status.state === 'error') return "The download didn't finish. Check the internet and try again.";
  return null;
}

// A slim bar along the bottom of the map when a newer version is out: Update
// downloads it (with its progress in the bar), then Restart now installs it.
// The × puts the bar away until the hub is opened again. It steps aside while
// drawing or editing, where the edit bar sits.
export function UpdateBanner({ updater, hidden = false }: { updater: Updater; hidden?: boolean }) {
  const { info, status } = updater;
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);
  if (!info?.available || hiddenFor === info.latest || hidden) return null;
  const text =
    status.state === 'downloading'
      ? `Downloading Fenceline ${info.latest}, ${status.percent}%. You can keep working.`
      : status.state === 'ready'
        ? `Fenceline ${info.latest} is downloaded. Restart to finish; your maps and photos stay put.`
        : status.state === 'error'
          ? "The update didn't finish downloading. Check the internet and try again."
          : `Fenceline ${info.latest} is available (you have ${info.current}).`;
  return (
    <div className="update-bar" role="status">
      <span className="update-bar-dot" aria-hidden />
      <span className="update-bar-text">{text}</span>
      {status.state === 'downloading' && <progress value={status.percent} max={100} aria-label="Download progress" />}
      {status.state === 'ready' ? (
        <button className="primary" onClick={() => void window.hub?.installUpdate()}>
          Restart now
        </button>
      ) : status.state === 'error' ? (
        <>
          <button className="primary" onClick={() => void window.hub?.downloadUpdate()}>
            Try again
          </button>
          <button onClick={() => void window.hub?.downloadUpdateInBrowser()}>Use the browser</button>
        </>
      ) : status.state === 'downloading' ? null : (
        <button className="primary" onClick={() => void window.hub?.downloadUpdate()}>
          Update
        </button>
      )}
      <button className="link-button" onClick={() => void window.hub?.openReleaseNotes()}>
        What&apos;s new
      </button>
      <button className="icon update-bar-close" onClick={() => setHiddenFor(info.latest)} aria-label="Hide until the hub is opened again" title="Hide until the hub is opened again">
        ×
      </button>
    </div>
  );
}

// Settings: the version on this PC and a manual check.
export function UpdateSettings({ updater }: { updater: Updater }) {
  const { info, status } = updater;
  const [state, setState] = useState<'idle' | 'checking' | 'error'>('idle');
  if (!window.hub?.checkForUpdate) return null;
  const check = () => {
    setState('checking');
    updater
      .check()
      .then(() => setState('idle'))
      .catch(() => setState('error'));
  };
  return (
    <section className="sidebar-section">
      <h2>App version</h2>
      <p className="hint">
        {info ? `This PC has version ${info.current}. ` : ''}
        {state === 'checking'
          ? 'Checking for a newer version…'
          : state === 'error'
            ? "Couldn't reach GitHub to check. Try again when you're online."
            : info?.available
              ? (statusText(status) ?? `Version ${info.latest} is ready to download.`)
              : info
                ? 'This is the newest version.'
                : 'The hub checks for a newer version each time it opens.'}
      </p>
      <div className="phone-buttons">
        {info?.available ? (
          <UpdateButtons status={status} />
        ) : (
          <button onClick={check} disabled={state === 'checking'}>
            Check for updates
          </button>
        )}
        <button onClick={() => void window.hub?.openReleaseNotes()}>What's new</button>
      </div>
    </section>
  );
}
