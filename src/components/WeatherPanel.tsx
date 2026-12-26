// The Weather tab: the family's own Tempest station, now and over the last month.
import { useState } from 'react';

import { askConfirm } from '@/components/ConfirmDialog';
import { StationWeather } from '@/components/StationWeather';
import type { ModelWeather } from '@/data/useModelWeather';
import type { Station } from '@/data/useStation';
import type { TempestOutlook } from '@/data/useTempestForecast';
import { agoText, STATION_STALE_MS } from '@/lib/station';
import { fetchFeedNow, weatherAddress } from '@/lib/stationFeed';

// The always-on weather address phones use (cloudflare/weather-worker.js), kept on the camp.
export interface PhoneWeather {
  // Null when this hub can't change it: no camp, or not one of its partners.
  save: ((address: string | null) => Promise<void>) | null;
  address: string | null;
}

// The station's pin on the map.
export interface StationPlace {
  // Whether it's known where the station is.
  known: boolean;
  // Moved by hand from where Tempest has it.
  moved: boolean;
  unlocked: boolean;
  onUnlock(on: boolean): void;
  onReset(): void;
}

function PlaceRow({ place }: { place: StationPlace }) {
  return (
    <div className="station-place">
      <button className={`pin-lock${place.unlocked ? ' unlocked' : ''}`} onClick={() => place.onUnlock(!place.unlocked)} aria-pressed={place.unlocked}>
        {place.unlocked ? 'Lock pin' : place.known ? 'Unlock pin to move' : 'Put pin on the map'}
      </button>
      {place.moved && (
        <button className="link-button" onClick={place.onReset}>
          Put back where Tempest has it
        </button>
      )}
      {place.unlocked && <p className="hint">Drag the blue pin on the map to where the station stands. It locks again when you press Lock pin or go back.</p>}
    </div>
  );
}

export function WeatherPanel({ station, place, now, phones, model, tempest, onClose }: { tempest: TempestOutlook; station: Station; place: StationPlace; now: number; model: ModelWeather; phones: PhoneWeather; onClose(): void }) {
  return (
    <div className="forecast station-view">
      <div className="forecast-header">
        <button className="back" onClick={onClose}>
          ‹ Back
        </button>
        <h2>Weather</h2>
      </div>
      {station.info === undefined ? <p className="empty">Looking for your station…</p> : station.info === null ? <Connect station={station} /> : <Readings station={station} place={place} now={now} model={model} tempest={tempest} />}
      {(phones.save || phones.address) && <PhonesBlock key={phones.address} phones={phones} />}
    </div>
  );
}

function PhonesBlock({ phones }: { phones: PhoneWeather }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(phones.address ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { save } = phones;
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <section className="station-phones">
      <h2>Weather on phones</h2>
      <p>
        {phones.address
          ? 'Phones in your camp read the station themselves, whether or not a hub is running.'
          : 'Phones in your camp get the last 24 hours while a connected hub is running. With an always-on weather address they read the station themselves, any time.'}
      </p>
      {phones.address && !editing && <p className="hint">{phones.address.replace('https://', '')}</p>}
      {save && !editing && (
        <button onClick={() => setEditing(true)}>{phones.address ? 'Change address' : 'Add weather address'}</button>
      )}
      {save && editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const address = weatherAddress(text);
              if (!address) throw new Error('That should look like fenceline-weather.yourname.workers.dev');
              // Only an address that answers with a reading goes to the phones.
              await fetchFeedNow(address);
              await save(address);
            });
          }}
        >
          <input type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="fenceline-weather.yourname.workers.dev" aria-label="Weather address" autoComplete="off" spellCheck={false} autoFocus />
          <div className="station-phones-buttons">
            <button className="primary" disabled={busy || !text.trim()}>
              {busy ? 'Checking…' : 'Check and save'}
            </button>
            {phones.address && (
              <button type="button" disabled={busy} onClick={() => void run(() => save(null))}>
                Remove
              </button>
            )}
            <button type="button" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
          <p className="hint">Setup steps are in the README under Weather on phones around the clock. Never put your Tempest token here.</p>
        </form>
      )}
      {error && (
        <p className="hint warn" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function Connect({ station }: { station: Station }) {
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!window.hub) return <p className="empty">Your weather station shows in the desktop app.</p>;
  return (
    <form
      className="station-connect"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await station.connect(token);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
          setBusy(false);
        }
      }}
    >
      <p>Connect your Tempest to see the weather at your place, and keep a record of it on this PC.</p>
      <ol>
        <li>
          Open{' '}
          <button type="button" className="link-button" onClick={() => void window.hub?.tempestOpenTokens()}>
            your Tempest account
          </button>{' '}
          and sign in. The tokens are under Settings, Data Authorizations.
        </li>
        <li>Press Create Token and copy it.</li>
        <li>Paste it here.</li>
      </ol>
      <input type="password" className="station-token" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Tempest token" aria-label="Tempest token" autoComplete="off" spellCheck={false} />
      <button className="primary" disabled={busy || !token.trim()}>
        {busy ? 'Connecting…' : 'Connect'}
      </button>
      {(error ?? station.error) && (
        <p className="hint warn" role="alert">
          {error ?? station.error}
        </p>
      )}
      <p className="hint">The token stays on this PC, locked by Windows. It isn&apos;t shared with your camp or put in backups.</p>
    </form>
  );
}

function Readings({ station, place, now, model, tempest }: { tempest: TempestOutlook; station: Station; place: StationPlace; now: number; model: ModelWeather }) {
  const [days, setDays] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const reading = station.now;
  const info = station.info!;
  const stale = reading !== null && now - reading.time > STATION_STALE_MS;

  return (
    <>
      {info.stations.length > 1 ? (
        <select value={info.stationId} aria-label="Station" onChange={(e) => station.pick(Number(e.target.value)).catch((err: Error) => setError(err.message))}>
          {info.stations.map((s) => (
            <option key={s.stationId} value={s.stationId}>
              {s.name}
            </option>
          ))}
        </select>
      ) : (
        <p className="station-name">{info.name}</p>
      )}
      <PlaceRow place={place} />
      {(error ?? station.error) && (
        <p className="hint warn" role="alert">
          {error ?? station.error}
        </p>
      )}
      {stale && <p className="hint warn">The last reading came in {agoText(reading.time, now)}. Check that the station&apos;s hub has power and internet.</p>}

      {!reading && !station.error && <p className="empty">Getting the latest reading…</p>}

      {reading && <StationWeather
        name={info.name}
        reading={reading}
        hours={station.hours}
        now={now}
        days={days}
        onDays={setDays}
        loading={station.syncing}
        model={typeof info.lat === 'number' ? model : null}
        tempest={tempest}
        scored
        status={station.syncing && <p className="hint">Saving the station&apos;s history to this PC… The first time takes a minute.</p>}
        note={<p className="hint">Gusts in mph, rain in inches. Hourly readings are kept in the weather folder beside your hub data.</p>}
      />}

      <p className="hint forecast-source">
        Data from{' '}
        <a href="https://tempest.earth" target="_blank" rel="noreferrer">
          WeatherFlow Tempest
        </a>
        .{' '}
        <button className="link" onClick={station.refresh}>
          Refresh
        </button>
        {' · '}
        <button
          className="link"
          onClick={async () => {
            if (await askConfirm('Disconnect the weather station? Readings already saved on this PC stay.', { ok: 'Disconnect' })) await station.disconnect().catch((err: Error) => setError(err.message));
          }}
        >
          Disconnect
        </button>
      </p>
    </>
  );
}
