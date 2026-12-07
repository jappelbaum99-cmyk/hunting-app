import { useState } from 'react';

import { ConfirmDelete } from '@/components/ConfirmDelete';
import { Icon } from '@/components/Icon';
import { useEscape } from '@/lib/useEscape';
import { acresOf, formatAcres } from '@/lib/geo';
import {
  BROWSE_ADVICE,
  goalOf,
  plantingWarnings,
  soilReport,
  browseLevel,
  browseShare,
  cageChecks,
  latestTest,
  liveCages,
  nitrogenAfterCredit,
  rotationOf,
  soilTrend,
  soilWork,
  suggestCrops,
  SUN_LABELS,
  TREND_LABELS,
  type Equipment,
  type Ground,
  type HuntSeason,
  type Purpose,
  type Suggestion,
  type Sun,
  type TrendKey,
} from '@/lib/foodPlots';
import { formatPlotDate, saveEntry, todayDate } from '@/lib/plotLog';
import { healthChecks, plotSteps, scheduleFromPlan, SOIL_HEALTH, yearPlan, type PlanOptions, type PlanStep } from '@/lib/plotPlan';
import { MONTH_NAMES } from '@/lib/schedules';
import type { BrowseCage, CageCheck, MapArea, PlotGoal, SoilHealthCheck } from '@/types/models';

interface Props {
  plots: MapArea[];
  initialId: string | null;
  onSaveArea(area: MapArea): void;
  onAddTask(text: string): void;
  onShowOnMap(area: MapArea): void;
  // Opens Soil Tests to add results.
  onOpenSoilTests(): void;
  // Plots with a stand close by (their purpose is guessed as Hunting).
  nearStandIds: string[];
  onClose(): void;
}

// Land Management › Food Plots: for each plot, what to plant and when, what
// should follow what was planted, its soil over time, and its browse cages.
export function FoodPlotWindow(props: Props) {
  const plots = [...props.plots].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const [pickId, setPickId] = useState<string | null>(props.initialId ?? plots[0]?.id ?? null);
  const plot = plots.find((p) => p.id === pickId) ?? null;
  useEscape(true, props.onClose);

  return (
    <div className="soil-window-backdrop" role="dialog" aria-label="Food plots">
      <div className="soil-window">
        <header className="soil-window-head">
          <h2>Food Plots</h2>
          <button className="icon" onClick={props.onClose} title="Close" aria-label="Close">
            <Icon name="close" size={16} />
          </button>
        </header>
        <div className="soil-window-body">
          <nav className="soil-window-list">
            <div className="soil-list-head">Plots</div>
            {plots.length === 0 && <p className="hint">No food plots yet. Draw an area and make its type Food plot.</p>}
            {plots.map((p) => {
              const test = latestTest(p);
              return (
                <button key={p.id} className={`soil-list-row${p.id === pickId ? ' active' : ''}`} onClick={() => setPickId(p.id)}>
                  <span className="row-title">{p.name || 'Food plot'}</span>
                  <span className="row-detail">
                    {formatAcres(acresOf(p.geometry))}
                    {p.planted ? ` · ${p.planted}` : ''}
                  </span>
                  {test?.ph != null && <span className="soil-badge">pH {test.ph}</span>}
                </button>
              );
            })}
          </nav>
          <section className="soil-window-main plot-main">
            {plot ? <PlotDetail key={plot.id} plot={plot} {...props} /> : <p className="empty">Pick a food plot on the left.</p>}
          </section>
        </div>
      </div>
    </div>
  );
}

function PlotDetail({ plot, onSaveArea, onAddTask, onShowOnMap, onOpenSoilTests, nearStandIds }: { plot: MapArea } & Props) {
  const acres = acresOf(plot.geometry);
  const test = latestTest(plot);
  const opts = { nearStand: nearStandIds.includes(plot.id) };
  return (
    <div className="plot-detail">
      <div className="plot-detail-head">
        <div>
          <h3>{plot.name || 'Food plot'}</h3>
          <span className="muted">
            {formatAcres(acres)}
            {plot.planted ? ` · ${plot.planted}${plot.plantedOn ? ` since ${formatPlotDate(plot.plantedOn)}` : ''}` : ' · nothing planted logged'}
            {test ? ` · soil tested ${formatPlotDate(test.date)}` : ' · no soil test'}
          </span>
        </div>
        <button onClick={() => onShowOnMap(plot)}>Show on map</button>
      </div>
      <GoalCard plot={plot} onSaveArea={onSaveArea} nearStand={opts.nearStand} />
      <PlanCard plot={plot} onSaveArea={onSaveArea} onAddTask={onAddTask} onOpenSoilTests={onOpenSoilTests} opts={opts} />
      <SoilReportCard plot={plot} onOpenSoilTests={onOpenSoilTests} />
      <YearCard plot={plot} onSaveArea={onSaveArea} opts={opts} />
      <WhatToPlant plot={plot} onAddTask={onAddTask} opts={opts} />
      <RotationCard plot={plot} />
      <SoilTrends plot={plot} />
      <HealthChecks plot={plot} onSaveArea={onSaveArea} />
      <Cages plot={plot} onSaveArea={onSaveArea} />
    </div>
  );
}

// The plan: steps in order, each done, next or later, from what the plot knows.
function PlanCard({
  plot,
  onSaveArea,
  onAddTask,
  onOpenSoilTests,
  opts,
}: {
  plot: MapArea;
  onSaveArea(a: MapArea): void;
  onAddTask(text: string): void;
  onOpenSoilTests(): void;
  opts: PlanOptions;
}) {
  const steps = plotSteps(plot, plot.sun ?? null, Date.now(), opts);
  const nextId = steps.find((s) => s.state === 'now')?.id ?? null;
  const [open, setOpen] = useState<string | null>(nextId);
  const [added, setAdded] = useState<string[]>([]);
  const log = (step: PlanStep, action: 'limed' | 'fertilized' | 'planted') => {
    const what = action === 'planted' ? (step.status.split(': ').slice(1).join(': ') || 'Planted') : null;
    onSaveArea(saveEntry(plot, { id: crypto.randomUUID(), action, what, date: todayDate(), notes: null, createdAt: new Date().toISOString(), deletedAt: null }));
  };
  return (
    <section className="plot-card">
      <h3>Plan</h3>
      <p className="hint">What to do, in order. It reads the soil tests and the plot log, so adding results or logging work moves it along.</p>
      <ol className="plan-steps">
        {steps.map((step, i) => {
          const isOpen = open === step.id;
          const isNext = step.id === nextId;
          return (
            <li key={step.id} className={`plan-step ${step.state}${isNext ? ' next' : ''}`}>
              <button className="plan-step-head" onClick={() => setOpen(isOpen ? null : step.id)} aria-expanded={isOpen}>
                <span className="plan-step-num" aria-hidden>
                  {step.state === 'done' ? '✓' : i + 1}
                </span>
                <span className="plan-step-text">
                  <strong>
                    {step.title}
                    {isNext && <span className="plan-next-tag">Do this next</span>}
                  </strong>
                  <span className="muted">{step.status}</span>
                </span>
              </button>
              {isOpen && (
                <div className="plan-step-body">
                  <p>{step.why}</p>
                  <ul>
                    {step.how.map((h) => (
                      <li key={h}>{h}</li>
                    ))}
                  </ul>
                  <div className="plan-step-actions">
                    {step.action === 'soil_test' && (
                      <button className="primary" onClick={onOpenSoilTests}>
                        Add soil test results
                      </button>
                    )}
                    {step.action === 'health' && (
                      <button className="primary" onClick={() => document.getElementById('health-checks')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                        Log a soil health check
                      </button>
                    )}
                    {step.state === 'now' && (step.action === 'log_limed' || step.action === 'log_fertilized' || step.action === 'log_planted') && (
                      <button className="primary" onClick={() => log(step, step.action === 'log_limed' ? 'limed' : step.action === 'log_fertilized' ? 'fertilized' : 'planted')}>
                        Log it done today
                      </button>
                    )}
                    {step.boardText && step.state !== 'done' && (
                      <button
                        disabled={added.includes(step.id)}
                        onClick={() => {
                          onAddTask(step.boardText!);
                          setAdded([...added, step.id]);
                        }}
                      >
                        {added.includes(step.id) ? 'On the Action Board' : 'Add to Action Board'}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// The year, month by month, and adding it to the plot's schedules (cards come
// up on the Action Board ahead of each window).
function YearCard({ plot, onSaveArea, opts }: { plot: MapArea; onSaveArea(a: MapArea): void; opts: PlanOptions }) {
  const tasks = yearPlan(plot, Date.now(), opts);
  const fresh = scheduleFromPlan(plot, tasks);
  const [done, setDone] = useState(false);
  const months = (m: [number, number]) => (m[0] === m[1] ? MONTH_NAMES[m[0] - 1] : `${MONTH_NAMES[m[0] - 1]}–${MONTH_NAMES[m[1] - 1]}`);
  return (
    <section className="plot-card">
      <h3>This year</h3>
      <p className="hint">A soil-health year shaped by the plot&apos;s goal, ground and soil: no tilling or spraying, the ground covered and something growing every month, and mixes instead of one crop.</p>
      <ol className="year-plan">
        {tasks.map((t) => (
          <li key={t.title}>
            <span className="year-months">{months(t.months)}</span>
            <span>
              <strong>{t.title}</strong>
              <span className="muted"> {t.detail}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="plan-step-actions">
        <button
          className="primary"
          disabled={fresh.length === 0 || done}
          onClick={() => {
            onSaveArea({ ...plot, schedules: [...(plot.schedules ?? []), ...fresh] });
            setDone(true);
          }}
        >
          {fresh.length === 0 || done ? 'In the schedules' : `Add to schedules (${fresh.length})`}
        </button>
        <span className="hint">Cards then come up on the Action Board ahead of each window.</span>
      </div>
      <details className="soil-health">
        <summary>Why this way: the five soil-health principles</summary>
        <ul>
          {SOIL_HEALTH.map((p) => (
            <li key={p.title}>
              <strong>{p.title}.</strong> {p.text}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

// Plot goal: what it's for, when it's hunted, the equipment, the ground and the sun.
function GoalCard({ plot, onSaveArea, nearStand }: { plot: MapArea; onSaveArea(a: MapArea): void; nearStand: boolean }) {
  const goal = goalOf(plot, nearStand);
  const set = (patch: Partial<PlotGoal>) => onSaveArea({ ...plot, goal: { ...(plot.goal ?? {}), ...patch } });
  const pick = <T extends string>(label: string, value: T | null, options: [T, string][], onPick: (v: T | null) => void, hint?: string) => (
    <label className="goal-row">
      <span>{label}</span>
      <select value={value ?? ''} onChange={(e) => onPick((e.target.value || null) as T | null)}>
        <option value="">Not set</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
  return (
    <section className="plot-card goal-card">
      <h3>Plot goal</h3>
      <div className="goal-grid">
        {pick<Purpose>('Purpose', goal.purpose, [['hunting', 'Hunting plot (near a stand)'], ['feeding', 'Feeding plot (year-round nutrition)']], (v) => set({ purpose: v }), goal.guessed ? 'Guessed: a stand is close by.' : undefined)}
        {pick<HuntSeason>('Season you hunt it', goal.season, [['early', 'Early bow season'], ['rut', 'The rut'], ['late', 'Late season'], ['all', 'All season']], (v) => set({ season: v }))}
        {pick<Equipment>('Equipment', goal.equipment, [['broadcast', 'ATV and broadcast spreader'], ['drill', 'Tractor and drill or planter']], (v) => set({ equipment: v }))}
        {pick<Ground>('Ground', goal.ground, [['wet', 'Wet (stays soggy in spring)'], ['normal', 'Normal'], ['dry', 'Dry or sandy'], ['rocky', 'Rocky or shallow']], (v) => set({ ground: v }))}
        {pick<Sun>('Sun', plot.sun ?? null, (Object.keys(SUN_LABELS) as Sun[]).map((x) => [x, SUN_LABELS[x]] as [Sun, string]), (v) => onSaveArea({ ...plot, sun: v }))}
      </div>
      <p className="hint">The plan, the year and What to plant here all go by these, with the soil test, the plot&apos;s size and the browse cage.</p>
    </section>
  );
}

// The soil test in plain words: each number rated, and the biggest problem.
function SoilReportCard({ plot, onOpenSoilTests }: { plot: MapArea; onOpenSoilTests(): void }) {
  const report = soilReport(latestTest(plot));
  return (
    <section className="plot-card">
      <h3>Soil report card</h3>
      {!report ? (
        <p className="hint">
          No soil test yet. <button className="link-button" onClick={onOpenSoilTests}>Add results</button> and each number shows here with what it means.
        </p>
      ) : (
        <>
          <table className="activity-table soil-report">
            <tbody>
              {report.rows.map((r) => (
                <tr key={r.key}>
                  <th>{r.label}</th>
                  <td>{r.value}</td>
                  <td>
                    <span className={`rating rating-${r.rating}`}>{r.rating === 'fair' ? 'Fair' : r.rating === 'good' ? 'Good' : r.rating === 'low' ? 'Low' : 'High'}</span>
                  </td>
                  <td>{r.meaning}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {report.limiting ? (
            <p className="soil-limiting">
              <strong>Biggest problem: {report.limiting.key === 'ph' ? 'pH' : report.limiting.label.toLowerCase()}.</strong> {report.limiting.meaning}
              {report.needsBuilding && ' The soil is poor enough that a season of soil builders comes first (see the Plan).'}
            </p>
          ) : (
            <p className="soil-limiting">Nothing is low: the soil can grow almost anything that fits your goal.</p>
          )}
          <p className="hint">Rules of thumb for food plots; phosphorus and potassium in lb/acre (ppm × 2). Missing numbers weren&apos;t entered from the lab report.</p>
        </>
      )}
    </section>
  );
}

// Yearly soil health checks: slake, infiltration, earthworms.
function HealthChecks({ plot, onSaveArea }: { plot: MapArea; onSaveArea(a: MapArea): void }) {
  const checks = healthChecks(plot);
  const blank = { date: todayDate(), slake: '' as '' | 'holds' | 'some' | 'falls', minutes: '', worms: '', notes: '' };
  const [draft, setDraft] = useState(blank);
  const ok = draft.date && (draft.slake || draft.minutes !== '' || draft.worms !== '');
  const save = () => {
    if (!ok) return;
    const check: SoilHealthCheck = {
      id: crypto.randomUUID(),
      date: draft.date,
      slake: draft.slake || null,
      infiltrationMin: draft.minutes === '' ? null : Number(draft.minutes),
      worms: draft.worms === '' ? null : Math.round(Number(draft.worms)),
      notes: draft.notes.trim() || null,
      createdAt: new Date().toISOString(),
      deletedAt: null,
    };
    onSaveArea({ ...plot, healthChecks: [...(plot.healthChecks ?? []), check] });
    setDraft(blank);
  };
  const slakeWord = { holds: 'Holds together', some: 'Crumbles some', falls: 'Falls apart' };
  const tone = (c: SoilHealthCheck, k: 'slake' | 'min' | 'worms') =>
    k === 'slake' ? (c.slake === 'holds' ? 'good' : c.slake === 'some' ? 'fair' : 'low') : k === 'min' ? (c.infiltrationMin! <= 10 ? 'good' : c.infiltrationMin! <= 30 ? 'fair' : 'low') : c.worms! >= 10 ? 'good' : c.worms! >= 5 ? 'fair' : 'low';
  return (
    <section className="plot-card" id="health-checks">
      <h3>Soil health checks</h3>
      <p className="hint">Once a year, in spring when the soil is moist: a slake test, how fast an inch of water soaks in, and earthworms in a shovelful. Better each year means the soil is coming alive.</p>
      {checks.length > 0 && (
        <table className="activity-table">
          <thead>
            <tr>
              <th>Checked</th>
              <th>Slake</th>
              <th>Water soaks in</th>
              <th>Earthworms</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {checks.map((c) => (
              <tr key={c.id} title={c.notes ?? undefined}>
                <td>{formatPlotDate(c.date)}</td>
                <td>{c.slake ? <span className={`rating rating-${tone(c, 'slake')}`}>{slakeWord[c.slake]}</span> : '–'}</td>
                <td>{c.infiltrationMin != null ? <span className={`rating rating-${tone(c, 'min')}`}>{c.infiltrationMin} min</span> : '–'}</td>
                <td>{c.worms != null ? <span className={`rating rating-${tone(c, 'worms')}`}>{c.worms}</span> : '–'}</td>
                <td>
                  <button className="icon" aria-label="Remove this check" onClick={() => onSaveArea({ ...plot, healthChecks: (plot.healthChecks ?? []).map((x) => (x.id === c.id ? { ...x, deletedAt: new Date().toISOString() } : x)) })}>
                    <Icon name="close" size={12} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="cage-form">
        <input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} aria-label="Date checked" />
        <select value={draft.slake} onChange={(e) => setDraft({ ...draft, slake: e.target.value as typeof draft.slake })} aria-label="Slake test">
          <option value="">Slake test…</option>
          <option value="holds">Holds together</option>
          <option value="some">Crumbles some</option>
          <option value="falls">Falls apart</option>
        </select>
        <label>
          <span>Soaks in</span>
          <input type="number" min={0} step={1} inputMode="numeric" placeholder="min" value={draft.minutes} onChange={(e) => setDraft({ ...draft, minutes: e.target.value })} />
        </label>
        <label>
          <span>Worms</span>
          <input type="number" min={0} step={1} inputMode="numeric" placeholder="#" value={draft.worms} onChange={(e) => setDraft({ ...draft, worms: e.target.value })} />
        </label>
        <input type="text" placeholder="Notes (optional)" value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
        <button disabled={!ok} onClick={save}>
          Save check
        </button>
      </div>
    </section>
  );
}

function WhatToPlant({ plot, onAddTask, opts }: { plot: MapArea; onAddTask(text: string): void; opts: PlanOptions }) {
  const everything = suggestCrops(plot, plot.sun ?? null, Date.now(), opts);
  const all = everything.filter((s) => s.crop.group !== 'screen');
  const screens = everything.filter((s) => s.crop.group === 'screen');
  const [added, setAdded] = useState<string[]>([]);
  const group = (timing: Suggestion['timing'], title: string, hint: string) => {
    const list = all.filter((s) => s.timing === timing).slice(0, 4);
    if (!list.length) return null;
    return (
      <div className="plant-group">
        <h4>
          {title} <span className="muted">{hint}</span>
        </h4>
        <div className="plant-cards">
          {list.map((s) => {
            const poor = s.score >= (timing === 'now' ? 35 : timing === 'soon' ? 55 : 95);
            const task = `Plant ${s.crop.name.toLowerCase()} in ${plot.name || 'the food plot'} (${s.window}): about ${s.seedLbs} lb of seed${s.nitrogen ? `, ${s.nitrogen} lb N/acre` : ''}`;
            return (
              <div key={s.crop.id} className={`plant-card${poor ? ' poor' : ''}`}>
                <div className="plant-card-head">
                  <strong>
                    {s.crop.name}
                    {s.builder && <span className="plant-builder">Soil builder</span>}
                  </strong>
                  <span className="muted">{s.window}</span>
                </div>
                <p className="plant-why">{s.crop.why}</p>
                <p className="plant-amount">
                  About <strong>{s.seedLbs} lb</strong> of seed for this plot ({s.crop.rate} lb/acre broadcast){s.nitrogen ? ` · ${s.nitrogen} lb N/acre` : ''}
                  {timing === 'now' && s.closesIn != null ? ` · ${s.closesIn} day${s.closesIn === 1 ? '' : 's'} left` : ''}
                  {timing !== 'now' && s.opensIn ? ` · opens in ${s.opensIn} days` : ''}
                </p>
                <ul className="plant-checks">
                  {s.checks.map((c) => (
                    <li key={c.text} className={`check-${c.tone}`}>
                      <span aria-hidden>{c.tone === 'ok' ? '✓' : c.tone === 'warn' ? '⚠' : '✗'}</span> {c.text}
                    </li>
                  ))}
                </ul>
                <button
                  className="link-button"
                  disabled={added.includes(s.crop.id)}
                  onClick={() => {
                    onAddTask(task);
                    setAdded([...added, s.crop.id]);
                  }}
                >
                  {added.includes(s.crop.id) ? 'On the Action Board' : '+ Action Board'}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    );
  };
  return (
    <section className="plot-card">
      <h3>What to plant here</h3>
      <p className="hint">
        Every crop is checked against the soil test (pH, phosphorus, potassium, organic matter, texture), the plot (sun, size, ground), your goal (purpose, season,
        equipment), browse pressure from the cage, and what was planted before: ✓ fits, ⚠ a caution, ✗ a problem. Missouri rules of thumb from the University of Missouri and
        Missouri Department of Conservation food plot guides. Rates are for broadcasting; drilling takes less.
      </p>
      {!all.some((s) => s.timing === 'now') && <p className="plant-none">Nothing is in its planting window right now.</p>}
      {group('now', 'Plant now', 'in its window today')}
      {group('soon', 'Coming up', 'in the next three months')}
      {group('later', 'Later this year', '')}
      {screens.length > 0 && (
        <details className="plant-screens">
          <summary>Screens and cover crops (not deer food)</summary>
          <ul>
            {screens.map((sc) => (
              <li key={sc.crop.id}>
                <strong>{sc.crop.name}</strong> <span className="muted">{sc.window}</span> · {sc.crop.why}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function RotationCard({ plot }: { plot: MapArea }) {
  const rotation = rotationOf(plot);
  const n = nitrogenAfterCredit(plot);
  return (
    <section className="plot-card">
      <h3>Rotation</h3>
      {rotation.last && (
        <p className="muted">
          Last planted: <strong>{rotation.last.what}</strong> on {formatPlotDate(rotation.last.date)}
        </p>
      )}
      {plantingWarnings(rotation.last?.what ?? null).map((w) => (
        <p key={w} className="soil-limiting">
          {w}
        </p>
      ))}
      <ul className="plot-advice">
        {rotation.advice.map((a) => (
          <li key={a}>{a}</li>
        ))}
      </ul>
      {n && (
        <p className="plot-nitrogen">
          The soil test from {formatPlotDate(n.test.date)} asks for {n.asked} lb N/acre; less the legume credit, about <strong>{n.net} lb N/acre</strong>.
        </p>
      )}
    </section>
  );
}

function SoilTrends({ plot }: { plot: MapArea }) {
  const trend = soilTrend(plot);
  const work = soilWork(plot);
  const keys = (Object.keys(TREND_LABELS) as TrendKey[]).filter((k) => trend.filter((t) => t.values[k] != null).length >= 2);
  return (
    <section className="plot-card">
      <h3>Soil over time</h3>
      {trend.length < 2 || keys.length === 0 ? (
        <p className="hint">
          {trend.length === 0 ? 'No soil tests here yet.' : 'One soil test so far.'} With two or more, this charts pH, phosphorus, potassium and organic matter over the
          years, with lime and fertilizer from the plot log marked, so you can see whether they&apos;re working. Retest every 2 to 3 years.
        </p>
      ) : (
        <>
          <div className="soil-charts">
            {keys.map((k) => (
              <TrendChart key={k} k={k} points={trend.filter((t) => t.values[k] != null).map((t) => ({ date: t.date, value: t.values[k]! }))} work={work} />
            ))}
          </div>
          <p className="hint">
            <span className="trend-mark limed" /> limed <span className="trend-mark fertilized" /> fertilized (from the plot log). Phosphorus and potassium in lb/acre (ppm × 2).
          </p>
        </>
      )}
    </section>
  );
}

const W = 260;
const H = 110;
const PAD = { l: 34, r: 10, t: 10, b: 20 };

function TrendChart({ k, points, work }: { k: TrendKey; points: { date: string; value: number }[]; work: { date: string; what: 'limed' | 'fertilized' }[] }) {
  const info = TREND_LABELS[k];
  const t = (d: string) => Date.parse(`${d}T12:00:00`);
  const t0 = t(points[0].date);
  const t1 = Math.max(t(points[points.length - 1].date), t0 + 1);
  const values = points.map((p) => p.value);
  let lo = Math.min(...values, ...(info.good ? [info.good[0]] : []));
  let hi = Math.max(...values, ...(info.good ? [info.good[1]] : []));
  if (hi - lo < 1e-6) {
    lo -= 1;
    hi += 1;
  }
  const span = hi - lo;
  lo -= span * 0.1;
  hi += span * 0.1;
  const x = (d: string) => PAD.l + ((t(d) - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const fmt = (v: number) => (k === 'ph' || k === 'om' ? v.toFixed(1) : Math.round(v).toString());
  const marks = work.filter((w) => t(w.date) >= t0 && t(w.date) <= t1);
  const first = values[0];
  const last = values[values.length - 1];
  return (
    <figure className="trend-chart">
      <figcaption>
        <strong>{info.name}</strong>{' '}
        <span className="muted">
          {fmt(first)} → {fmt(last)}
          {info.unit ? ` ${info.unit}` : ''}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${info.name} from ${fmt(first)} to ${fmt(last)}`}>
        {info.good && (
          <rect className="trend-good" x={PAD.l} width={W - PAD.l - PAD.r} y={y(Math.min(hi, info.good[1]))} height={Math.max(0, y(Math.max(lo, info.good[0])) - y(Math.min(hi, info.good[1])))}>
            <title>Good range for most food plots: {info.good[0]} to {info.good[1]}</title>
          </rect>
        )}
        <line className="trend-axis" x1={PAD.l} x2={W - PAD.r} y1={H - PAD.b} y2={H - PAD.b} />
        {[lo + (hi - lo) * 0.1, hi - (hi - lo) * 0.1].map((v) => (
          <text key={v} className="trend-tick" x={PAD.l - 4} y={y(v) + 3} textAnchor="end">
            {fmt(v)}
          </text>
        ))}
        {marks.map((m, i) => (
          <line key={i} className={`trend-work ${m.what}`} x1={x(m.date)} x2={x(m.date)} y1={PAD.t} y2={H - PAD.b}>
            <title>
              {m.what === 'limed' ? 'Limed' : 'Fertilized'} {formatPlotDate(m.date)}
            </title>
          </line>
        ))}
        <polyline className="trend-line" points={points.map((p) => `${x(p.date)},${y(p.value)}`).join(' ')} />
        {points.map((p) => (
          <circle key={p.date} className="trend-dot" cx={x(p.date)} cy={y(p.value)} r={4}>
            <title>
              {formatPlotDate(p.date)}: {fmt(p.value)}
              {info.unit ? ` ${info.unit}` : ''}
            </title>
          </circle>
        ))}
        <text className="trend-tick" x={PAD.l} y={H - 5}>
          {new Date(t0).getFullYear()}
        </text>
        <text className="trend-tick" x={W - PAD.r} y={H - 5} textAnchor="end">
          {new Date(t1).getFullYear()}
        </text>
      </svg>
    </figure>
  );
}

function Cages({ plot, onSaveArea }: { plot: MapArea; onSaveArea(area: MapArea): void }) {
  const cages = liveCages(plot);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [setOn, setSetOn] = useState(todayDate());
  const now = () => new Date().toISOString();
  const saveCage = (cage: BrowseCage) => onSaveArea({ ...plot, cages: [...(plot.cages ?? []).filter((c) => c.id !== cage.id), { ...cage, updatedAt: now() }] });

  const latest = cages
    .flatMap((c) => cageChecks(c).map((k) => ({ cage: c, check: k })))
    .sort((a, b) => b.check.date.localeCompare(a.check.date))[0];
  const share = latest ? browseShare(latest.check) : null;

  return (
    <section className="plot-card">
      <h3>Browse cages</h3>
      <p className="hint">
        A small wire cage keeps deer off a patch of the plot. Now and then, measure the forage height inside the cage and out in the plot: the difference is how much deer
        are eating. Under a quarter is light, a quarter to a half moderate, over half heavy.
      </p>
      {share != null && (
        <p className={`browse-summary browse-${browseLevel(share)}`}>
          <strong>{Math.round(share * 100)}% eaten</strong> at the last check ({formatPlotDate(latest!.check.date)}). {BROWSE_ADVICE[browseLevel(share)]}
        </p>
      )}
      {cages.map((cage) => (
        <CageRow key={cage.id} cage={cage} onSave={saveCage} />
      ))}
      {adding ? (
        <div className="cage-form">
          <input type="text" placeholder="Where in the plot (optional), e.g. North end" value={name} onChange={(e) => setName(e.target.value)} />
          <label>
            <span>Put up</span>
            <input type="date" value={setOn} onChange={(e) => setSetOn(e.target.value)} />
          </label>
          <button
            className="primary"
            disabled={!setOn}
            onClick={() => {
              saveCage({ id: crypto.randomUUID(), name: name.trim() || null, setOn, checks: [], createdAt: now(), updatedAt: now(), deletedAt: null });
              setAdding(false);
              setName('');
            }}
          >
            Add cage
          </button>
          <button onClick={() => setAdding(false)}>Cancel</button>
        </div>
      ) : (
        <button onClick={() => setAdding(true)}>+ Add a browse cage</button>
      )}
    </section>
  );
}

function CageRow({ cage, onSave }: { cage: BrowseCage; onSave(cage: BrowseCage): void }) {
  const checks = cageChecks(cage);
  const blank = { date: todayDate(), inside: '', outside: '', notes: '' };
  const [draft, setDraft] = useState(blank);
  const inside = Number(draft.inside);
  const outside = Number(draft.outside);
  const ok = draft.date && inside > 0 && outside >= 0 && draft.outside !== '';
  const addCheck = () => {
    if (!ok) return;
    const check: CageCheck = { id: crypto.randomUUID(), date: draft.date, insideIn: inside, outsideIn: outside, notes: draft.notes.trim() || null, createdAt: new Date().toISOString(), deletedAt: null };
    onSave({ ...cage, checks: [...cage.checks, check] });
    setDraft(blank);
  };
  return (
    <div className="cage">
      <div className="cage-head">
        <strong>{cage.name || 'Cage'}</strong>
        <span className="muted">put up {formatPlotDate(cage.setOn)}</span>
        <ConfirmDelete label="Remove" question="Remove this cage and its checks?" onDelete={() => onSave({ ...cage, deletedAt: new Date().toISOString() })} />
      </div>
      {checks.length > 0 && (
        <table className="activity-table cage-table">
          <thead>
            <tr>
              <th>Checked</th>
              <th>Inside</th>
              <th>Outside</th>
              <th>Eaten</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {checks.map((c) => {
              const s = browseShare(c);
              return (
                <tr key={c.id} title={c.notes ?? undefined}>
                  <td>{formatPlotDate(c.date)}</td>
                  <td>{c.insideIn} in</td>
                  <td>{c.outsideIn} in</td>
                  <td>{s == null ? '–' : <span className={`browse-tag browse-${browseLevel(s)}`}>{Math.round(s * 100)}%</span>}</td>
                  <td>
                    <button
                      className="icon"
                      aria-label="Remove this check"
                      onClick={() => onSave({ ...cage, checks: cage.checks.map((x) => (x.id === c.id ? { ...x, deletedAt: new Date().toISOString() } : x)) })}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="cage-form">
        <input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} aria-label="Date checked" />
        <label>
          <span>Inside</span>
          <input type="number" min={0} step={0.5} inputMode="decimal" placeholder="in" value={draft.inside} onChange={(e) => setDraft({ ...draft, inside: e.target.value })} />
        </label>
        <label>
          <span>Outside</span>
          <input type="number" min={0} step={0.5} inputMode="decimal" placeholder="in" value={draft.outside} onChange={(e) => setDraft({ ...draft, outside: e.target.value })} />
        </label>
        <input type="text" placeholder="Notes (optional)" value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
        <button disabled={!ok} onClick={addCheck}>
          Save check
        </button>
      </div>
    </div>
  );
}
