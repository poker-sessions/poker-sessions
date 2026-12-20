// The importers the app recognises without help. Anything else goes to column matching (mapped.ts).
import { pokerBankrollTracker, pokerManager } from './apps';
import { ownCsv, type Importer } from './importers';
import type { Table } from './parse';

export const IMPORTERS: Importer[] = [pokerManager, pokerBankrollTracker, ownCsv];

/** The importer most sure about this table, or null. */
export function detect(t: Table): Importer | null {
  let best: Importer | null = null;
  let score = 0.5;
  for (const imp of IMPORTERS) {
    const s = imp.sniff(t);
    if (s > score) [best, score] = [imp, s];
  }
  return best;
}
