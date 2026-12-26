// The station beside the public weather for the same spot (Open-Meteo's estimate),
// on the hub's Weather tab and the phone's, with what's usual for those days.
import { HourChart } from '@/components/StationViews';
import type { ModelWeather } from '@/data/useModelWeather';
import { useUsualWeather } from '@/data/useUsualWeather';
import type { StationHour, StationNow } from '@/lib/station';
import { comparePairs, summarize, type Side } from '@/lib/stationCompare';
import { compassPointOf } from '@/lib/standRating';
import { placeFrom } from '@/lib/trails';
import { usualAt, usualOver } from '@/lib/usualWeather';
import { inHg, weatherAt } from '@/lib/weather';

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

export function StationCompare({ name, reading, hours, model, now, days }: { name: string; reading: StationNow; hours: StationHour[]; model: ModelWeather; now: number; days: number }) {
  const { forecast } = model;
  const usual = useUsualWeather(forecast);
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
  const names = ['Station', 'Public weather', ...(usual ? ['Usual for the day'] : [])];
  const withUsual = (text: string, n: number | undefined, show: (n: number) => string) => (n === undefined ? text : `${text}, usually ${show(n)}`);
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
            <dd>{forecast.grid ? `Open-Meteo's estimate for the area around a point ${placeFrom([forecast.lng, forecast.lat], [forecast.grid.lng, forecast.grid.lat])} the station` : "Open-Meteo's estimate for the area around the station"}</dd>
          </div>
          {usual && (
            <div>
              <dt className="station-key usual">Usual for the day</dt>
              <dd>
                Average of the same dates, {usual.years[0]} to {usual.years[1]}, from Open-Meteo&apos;s history{usual.grid && ` for the area around a point ${placeFrom([forecast.lng, forecast.lat], [usual.grid.lng, usual.grid.lat])} the station`}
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
          <HourChart title="Temperature" names={names} hours={pairs} start={start} end={end} value={(p) => p.station.tempF} other={(p) => p.model.tempF} usual={(p) => usualAt(usual, p.time)?.tempF ?? null} format={degrees} minSpan={10} detail={(p) => withUsual(`${p.station.tempF === null ? '–' : degrees(p.station.tempF)} and ${degrees(p.model.tempF)}`, usualAt(usual, p.time)?.tempF, degrees)} />
          <HourChart title="Wind" names={names} hours={pairs} start={start} end={end} value={(p) => p.station.windMph} other={(p) => p.model.windMph} usual={(p) => usualAt(usual, p.time)?.windMph ?? null} zero format={mph} minSpan={10} detail={(p) => withUsual(`${p.station.windMph === null ? '–' : mph(p.station.windMph)} and ${mph(p.model.windMph)}`, usualAt(usual, p.time)?.windMph, mph)} />
        </>
      )}
      {forecast && !sum && <p className="muted">No hours to compare yet for this time.</p>}
      <p className="muted station-compare-note">The public weather is an estimate for an area several miles across, with wind 33 feet up in the open. A station lower down or near trees and buildings reads lighter wind.</p>
    </section>
  );
}
