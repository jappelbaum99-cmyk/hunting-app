import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { useEscape } from '@/lib/useEscape';

// The hub's one "are you sure?" box, in place of the browser's grey pop-up
// (which some windows, like a preview pane, answer Cancel to on their own).
// askConfirm('Remove this?') resolves true for the OK button, false otherwise.
type Ask = { question: string; ok: string; cancel: string; danger: boolean; resolve(ok: boolean): void };
let show: ((ask: Ask) => void) | null = null;

export function askConfirm(question: string, options: { ok?: string; cancel?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    if (!show) {
      resolve(window.confirm(question));
      return;
    }
    show({ question, ok: options.ok ?? 'OK', cancel: options.cancel ?? 'Cancel', danger: options.danger ?? false, resolve });
  });
}

// Rendered once, in App.
export function ConfirmHost() {
  const [ask, setAsk] = useState<Ask | null>(null);
  useEffect(() => {
    show = (next) =>
      setAsk((current) => {
        current?.resolve(false);
        return next;
      });
    return () => {
      show = null;
    };
  }, []);
  const answer = (ok: boolean) => {
    ask?.resolve(ok);
    setAsk(null);
  };
  useEscape(!!ask, () => answer(false));
  if (!ask) return null;
  return createPortal(
    <div className="confirm-backdrop" onClick={(e) => e.target === e.currentTarget && answer(false)}>
      <div className="confirm-box" role="alertdialog" aria-modal="true" aria-label={ask.question}>
        <p>{ask.question}</p>
        <div className="confirm-actions">
          <button onClick={() => answer(false)}>{ask.cancel}</button>
          <button className={ask.danger ? 'danger' : 'primary'} onClick={() => answer(true)} autoFocus>
            {ask.ok}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
