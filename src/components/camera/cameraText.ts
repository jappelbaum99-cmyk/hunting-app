
import { DEER_KINDS } from '@/lib/reports';
import type { PhotoTally } from '@/types/models';

export function tallySummary(tally: PhotoTally[]): string {
  return tally
    .filter((t) => t.count > 0)
    .map((t) => `${t.count} ${t.count === 1 ? DEER_KINDS[t.kind].label.toLowerCase() : DEER_KINDS[t.kind].plural}${t.buckName ? ` (${t.buckName})` : ''}`)
    .join(', ');
}

export function shortDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

// The Custom… buck list's "New name…" choice.
export const NEW_BUCK = '\u0000new';
