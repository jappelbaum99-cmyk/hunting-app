import { useMemo, useState } from 'react';

import { qrModules, qrPath } from '@/lib/qr';
import { campJoinUrl } from '@/lib/site';

// The camp code and a QR code to show someone, so they can join from your
// phone: their camera opens the phone page with the code filled in.
export function CampInvite({ campName, code, onMessage }: { campName: string; code: string; onMessage(m: string): void }) {
  const [open, setOpen] = useState(false);
  const url = campJoinUrl(code);
  const modules = useMemo(() => qrModules(url), [url]);
  const quiet = 4;
  const size = modules.length + quiet * 2;

  const share = async () => {
    const text = `Join ${campName} on Fenceline. Camp code: ${code}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `Join ${campName}`, text, url });
        return;
      }
      await navigator.clipboard.writeText(`${text}\n${url}`);
      onMessage('Invite link copied.');
    } catch (error) {
      if ((error as DOMException).name !== 'AbortError') onMessage("Couldn't share the invite. Read them the code instead.");
    }
  };

  return (
    <div className="camp-invite">
      <h3>Invite someone</h3>
      <p className="field-hint">Camp code</p>
      <p className="camp-invite-code">{code}</p>
      {open ? (
        <>
          <svg viewBox={`${-quiet} ${-quiet} ${size} ${size}`} role="img" aria-label={`QR code to join ${campName}`} shapeRendering="crispEdges" onClick={() => setOpen(false)}>
            <rect x={-quiet} y={-quiet} width={size} height={size} fill="#fff" />
            <path d={qrPath(modules)} fill="#000" />
          </svg>
          <p className="field-hint">Have them point their phone's camera at this. It opens the phone page with the code filled in.</p>
        </>
      ) : (
        <button className="big-button" onClick={() => setOpen(true)}>
          Show QR code
        </button>
      )}
      <button className="end-button" onClick={() => void share()}>
        Share invite link
      </button>
    </div>
  );
}
