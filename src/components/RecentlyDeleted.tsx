import { useState } from 'react';

import { useHubData, type Collection } from '@/data/HubDataProvider';

// What each kind of record is called, and its name in the list.
const KINDS: { collection: Collection; label: string; name(r: Record<string, unknown>): string }[] = [
  { collection: 'markers', label: 'Pin', name: (r) => String(r.name || r.type || 'Pin') },
  { collection: 'areas', label: 'Area', name: (r) => String(r.name || 'Area') },
  { collection: 'sections', label: 'Section', name: (r) => String(r.name || 'Section') },
  { collection: 'properties', label: 'Property', name: (r) => String(r.name || 'Property') },
  { collection: 'trails', label: 'Trail', name: (r) => String(r.name || 'Trail') },
  { collection: 'reports', label: 'Hunt report', name: (r) => `Hunt ${String(r.start ?? '').slice(0, 10)}` },
  { collection: 'plans', label: 'Plan', name: (r) => String(r.title || r.name || 'Plan') },
  { collection: 'overlays', label: 'Map image', name: (r) => String(r.name || 'Map image') },
  { collection: 'actionItems', label: 'Board card', name: (r) => String(r.text || 'Card').slice(0, 60) },
];

const DAYS = 90;

// Settings › Recently deleted: everything deleted in the last 90 days, newest
// first, with Restore. Nothing is ever erased (records are only marked deleted),
// so this just takes the mark off. Trail camera photos aren't listed: their
// files went to the Recycle Bin and come back from there.
export function RecentlyDeleted() {
  const hub = useHubData();
  const [showAll, setShowAll] = useState(false);
  const [restored, setRestored] = useState<string[]>([]);
  const data = hub.allData;
  if (!data) return null;
  const since = Date.now() - DAYS * 86_400_000;
  const items = KINDS.flatMap((k) =>
    ((data[k.collection] ?? []) as unknown as Record<string, unknown>[])
      .filter((r) => typeof r.deletedAt === 'string' && Date.parse(r.deletedAt as string) >= since)
      .map((r) => ({ kind: k, id: String(r.id), name: k.name(r), at: r.deletedAt as string })),
  ).sort((a, b) => b.at.localeCompare(a.at));
  const shown = showAll ? items : items.slice(0, 8);

  return (
    <section className="sidebar-section recently-deleted">
      <h2>
        Recently deleted <span className="count">{items.length}</span>
      </h2>
      <p className="hint">Stands, pins, areas, sections, trails, hunts, plans, map images and board cards deleted in the last {DAYS} days. Restore puts one back as it was.</p>
      {items.length === 0 ? (
        <p className="empty">Nothing deleted lately.</p>
      ) : (
        <ul>
          {shown.map((item) => (
            <li key={`${item.kind.collection}-${item.id}`} className="deleted-row">
              <span className="backup-when">
                <strong>{item.name}</strong>
                <span className="muted">
                  {item.kind.label} · deleted {new Date(item.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                </span>
              </span>
              <button
                disabled={restored.includes(item.id)}
                onClick={() => {
                  hub.restoreRecord(item.kind.collection, item.id);
                  setRestored([...restored, item.id]);
                }}
              >
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
      {items.length > 8 && (
        <button className="link-button" onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Show fewer' : `Show all ${items.length}`}
        </button>
      )}
    </section>
  );
}
