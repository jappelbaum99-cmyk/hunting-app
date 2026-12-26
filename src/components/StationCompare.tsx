// The station beside the public weather for the same spot (Open-Meteo's estimate),
// on the hub's Weather tab and the phone's, with what's usual for those days.
import type { ModelWeather } from '@/data/useModelWeather';
import type { StationHour, StationNow } from '@/lib/station';
import { comparePairs, summarize, tempContest, type Side, type TempContest } from '@/lib/stationCompare';
import { compassPointOf } from '@/lib/standRating';
import { scoreForecasts, type ForecastRow, type Miss } from '@/lib/tempestForecast';
import { placeFrom } from '@/lib/trails';
import { usualAt, usualOver, type UsualWeather } from '@/lib/usualWeather';
import { inHg, weatherAt, type Forecast } from '@/lib/weather';

type Row = { label: string; side: Side | null; usual?: number | null; show(n: number): string; places: number; more: string; less: string };

function gap(row: Row): string {
  if (!row.side) return '–';
  // From the rounded numbers shown, so the row adds up.
  const by = Number((Number(row.side.station.toFixed(row.places)) - Number(row.side.model.toFixed(row.places))).toFixed(row.places));
  if (by === 0) return 'Same';
  return `${row.show(Math.abs(by))} ${by > 0 ? row.more : row.less}`;
}

const degrees = (n: number) => `${Math.round(n)}°`;
const mph = (n: number) => `${Math.round(n)} mph`;
const whole = (n: number) => String(Math.round(n));
const hundredths = (n: number) => n.toFixed(2);
const temp = { show: degrees, places: 0, more: 'warmer', less: 'colder' };
// The unit is in the row's name, so four columns fit a phone.
const wind = { show: whole, places: 0, more: 'stronger', less: 'lighter' };

// A map square's middle, to look up on any map.
const spot = (at: { lat: number; lng: number }) => `${at.lat.toFixed(3)}, ${at.lng.toFixed(3)}`;

function Table({ rows, caption, usual }: { rows: Row[]; caption: string; usual: boolean }) {
  return (
    <table className="station-days station-versus">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">
            <span className="sr-only">Measure</span>
          </th>
          <th scope="col">Station</th>
          <th scope="col">Public</th>
          <th scope="col">Station is</th>
          {usual && (
            <th scope="col" className="station-faint">
              Usual
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label}>
            <th scope="row">{r.label}</th>
            <td>{r.side ? r.show(r.side.station) : '–'}</td>
            <td>{r.side ? r.show(r.side.model) : '–'}</td>
            <td>{gap(r)}</td>
            {usual && <td className="station-faint">{typeof r.usual === 'number' ? r.show(r.usual) : '–'}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function StationCompare({ name, reading, hours, model, usual, now, days, tempest, scored }: { tempest: boolean; scored?: boolean; name: string; reading: StationNow; hours: StationHour[]; model: ModelWeather; usual: UsualWeather | null; now: number; days: number }) {
  const { forecast } = model;
  const end = Math.floor(now / 3600_000) * 3600_000;
  const start = end - (days * 24 - 1) * 3600_000;
  const pairs = forecast ? comparePairs(hours, forecast, start, now) : [];
  const sum = summarize(pairs);
  const normal = usualOver(usual, pairs.map((p) => p.time));
  const at = forecast && now - reading.time < 60 * 60_000 ? weatherAt(forecast, reading.time) : null;
  const normalNow = usualAt(usual, reading.time);
  const side = (station: number | null, m: number | undefined): Side | null => (station === null || m === undefined ? null : { station, model: m });
  const period = days === 1 ? 'Last 24 hours' : `Last ${days} days`;
  const by = sum?.temp ? Math.round(sum.temp.station) - Math.round(sum.temp.model) : 0;
  const when = (time: number) => new Date(time).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' });
  return (
    <section className="station-compare">
      <h2>Your station and the public weather</h2>
      {!forecast && <p className="muted">{model.error ? `Couldn't get the public weather: ${model.error}.` : 'Getting the public weather…'}</p>}
      {forecast && (
        <dl className="station-sources">
          <div>
            <dt className="station-key">Station</dt>
            <dd>{name}, your Tempest</dd>
          </div>
          <div>
            <dt className="station-key other">Public weather</dt>
            <dd>
              Not one station. It&apos;s NOAA&apos;s US weather model, which blends official stations, radar, satellites and balloons into a value for each map square about 2 miles across. {forecast.grid ? `Yours is centered at ${spot(forecast.grid)}, ${placeFrom([forecast.lng, forecast.lat], [forecast.grid.lng, forecast.grid.lat])} the station.` : ''} From Open-Meteo.
            </dd>
          </div>
          {tempest && (
            <div>
              <dt className="station-key tempest">Tempest forecast</dt>
              <dd>Tempest&apos;s own forecast for your station.{scored && ' On the charts of days gone by, it’s what Tempest had said about a day ahead, from when this hub started saving it.'}</dd>
            </div>
          )}
          {usual && (
            <div>
              <dt className="station-key usual">Usual for the day</dt>
              <dd>
                Average of the same dates, {usual.years[0]} to {usual.years[1]}, from Open-Meteo&apos;s history (the European weather center&apos;s models).{usual.grid && ` The square is centered at ${spot(usual.grid)}, ${placeFrom([forecast.lng, forecast.lat], [usual.grid.lng, usual.grid.lat])} the station.`}
              </dd>
            </div>
          )}
        </dl>
      )}
      {sum?.temp && (
        <p>
          {by === 0 ? 'On average, temperatures here were about the same as the public weather said.' : `On average it was ${Math.abs(by)}° ${by > 0 ? 'warmer' : 'colder'} here than the public weather said.`}
          {sum.biggest && Math.abs(sum.biggest.diff) >= 2 && ` The biggest gap was ${Math.round(Math.abs(sum.biggest.diff))}° ${sum.biggest.diff > 0 ? 'warmer' : 'colder'}, ${when(sum.biggest.time)}.`}
          {sum.wind && ` Wind averaged ${mph(sum.wind.station)} at the station against the public weather's ${mph(sum.wind.model)}.`}
          {sum.sameWind !== null && ` When the wind was steady, the two agreed on its direction ${Math.round(sum.sameWind * 100)}% of the time.`}
        </p>
      )}
      {at && (
        <Table
          caption="Right now"
          usual={!!usual}
          rows={[
            { label: 'Temperature', side: side(reading.tempF, at.tempF), usual: normalNow?.tempF, ...temp },
            { label: 'Wind, mph', side: side(reading.windMph, at.windMph), usual: normalNow?.windMph, ...wind },
            { label: 'Gusts, mph', side: side(reading.gustMph, at.gustMph), ...wind },
            { label: 'Pressure, inHg', side: side(reading.pressureHpa === null ? null : inHg(reading.pressureHpa), inHg(at.pressureHpa)), show: hundredths, places: 2, more: 'higher', less: 'lower' },
          ]}
        />
      )}
      {at && reading.windFromDeg !== null && !!reading.windMph && (
        <p className="muted">
          Wind from: station {compassPointOf(reading.windFromDeg)}, public weather {compassPointOf(at.windFromDeg)}
        </p>
      )}
      {sum && (
        <>
          <Table
            caption={period}
            usual={!!usual}
            rows={[
              { label: 'Average temp', side: sum.temp, usual: normal?.tempF, ...temp },
              { label: days === 1 ? 'Low' : 'Average low', side: sum.low, usual: normal?.lowF, ...temp },
              { label: days === 1 ? 'High' : 'Average high', side: sum.high, usual: normal?.highF, ...temp },
              { label: 'Avg wind, mph', side: sum.wind, usual: normal?.windMph, ...wind },
              { label: 'Top gust, mph', side: sum.gust, ...wind },
              { label: 'Rain, inches', side: sum.rain, usual: normal?.rainIn, show: hundredths, places: 2, more: 'more', less: 'less' },
            ]}
          />
        </>
      )}
      {forecast && !sum && <p className="muted">No hours to compare yet for this time.</p>}
      <p className="muted station-compare-note">The public weather is an estimate for an area several miles across, with wind 33 feet up in the open. A station lower down or near trees and buildings reads lighter wind.</p>
    </section>
  );
}

// Whose temperatures the Hunt Forecast goes by, and why.
function TempsInUse({ contest }: { contest: TempContest | null }) {
  const missed = contest && <> Checked over {contest.hours} hours, Tempest missed by {contest.tempest.toFixed(1)}° and the corrected public weather by {contest.corrected.toFixed(1)}°.</>;
  return (
    <p>
      <strong>Hunt Forecast temperatures:</strong>{' '}
      {contest?.useTempest
        ? 'Tempest, for the next 3 days, because it has come closer.'
        : contest && contest.hours >= contest.needed
          ? 'the public weather, corrected by your station. It has done as well or better.'
          : `the public weather, corrected by your station. It switches to Tempest by itself if Tempest proves closer over about two weeks (${contest?.hours ?? 0} of ${contest?.needed ?? 300} hours checked).`}
      {missed} Wind stays with the public weather.
    </p>
  );
}

// Whose forecast, made about a day ahead, came closer to what the station measured.
export function StationScore({ forecast, log, hours, now }: { forecast: Forecast | null; log: ForecastRow[]; hours: StationHour[]; now: number }) {
  const score = scoreForecasts(log, hours, now);
  const contest = forecast && tempContest(log, hours, forecast, now);
  const row = (label: string, miss: Miss | null, unit: string) => {
    if (!miss) return null;
    const [t, m] = [miss.tempest.toFixed(1), miss.model.toFixed(1)];
    return (
      <tr>
        <th scope="row">{label}</th>
        <td>{t + unit}</td>
        <td>{m + unit}</td>
        <td>{t === m ? 'Same' : Number(t) < Number(m) ? 'Tempest' : 'Public'}</td>
      </tr>
    );
  };
  return (
    <section className="station-compare">
      <h2>Whose forecast is closer</h2>
      {score ? (
        <>
          <table className="station-days station-versus">
            <caption>How far off each was a day ahead, on average, over {score.hours} hours of the last 30 days</caption>
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">Measure</span>
                </th>
                <th scope="col">Tempest</th>
                <th scope="col">Public</th>
                <th scope="col">Closer</th>
              </tr>
            </thead>
            <tbody>
              {row('Temperature', score.temp, '°')}
              {row('Wind, mph', score.wind, '')}
            </tbody>
          </table>
          <p className="muted">
            Rain in those hours: {hundredths(score.rain.station)} in measured. Tempest had said {hundredths(score.rain.tempest)}, the public weather {hundredths(score.rain.model)}.
          </p>
        </>
      ) : (
        <p className="muted">While this hub runs, it saves what Tempest and the public weather each say about a day ahead, then checks them against your station. The first results take about two days.</p>
      )}
      <TempsInUse contest={contest} />
    </section>
  );
}
