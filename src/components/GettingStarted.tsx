// A short checklist for a new hub, on the map until it's done or hidden. Each
// step starts the thing it names and ticks itself off once it's been done.
export interface GettingStartedStep {
  id: string;
  label: string;
  hint: string;
  done: boolean;
  onStart(): void;
}

export function GettingStarted(props: { steps: GettingStartedStep[]; onHide(): void }) {
  const left = props.steps.filter((s) => !s.done).length;
  if (left === 0) return null;
  return (
    <section className="getting-started" aria-label="Getting started">
      <header>
        <h3>
          Getting started <span className="muted">{props.steps.length - left} of {props.steps.length}</span>
        </h3>
        <button className="link" onClick={props.onHide}>
          Hide
        </button>
      </header>
      <ol>
        {props.steps.map((s) => (
          <li key={s.id} className={s.done ? 'done' : ''}>
            <span className="getting-started-check" aria-hidden>
              {s.done ? '✓' : ''}
            </span>
            {s.done ? (
              <span className="getting-started-text">{s.label}</span>
            ) : (
              <button className="getting-started-text" onClick={s.onStart} title={s.hint}>
                <span>{s.label}</span>
                <small>{s.hint}</small>
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
