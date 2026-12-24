import type { TrainerMode } from './goalDetectors';
import { OLL_57, PLL_21, type AlgCaseEntry } from './ollPllData';
import zbllRaw from '../data/zbll.json';
import zblsRaw from '../data/zbls.json';
import { invertAlg } from './cubeEngine';
import { scoreAlgorithm } from './algScorer';

export interface TrainerCase {
  id: string;
  name: string;
  group: string;
  setup: string; // Inverse of reference alg (exact setup from solved)
  hint: string;  // #1 smoothest fingertrick alg
  alt?: string;  // #2 backup alg
  stm: number;
  smoothness: number;
}

function hydrate(entries: AlgCaseEntry[]): TrainerCase[] {
  return entries.map((e) => {
    const s = scoreAlgorithm(e.alg);
    return {
      id: e.id,
      name: e.name,
      group: e.group,
      setup: invertAlg(e.alg),
      hint: e.alg,
      alt: e.alt,
      stm: s.stm,
      smoothness: s.smoothnessRating,
    };
  });
}

export const CASE_BANK: Record<Exclude<TrainerMode, 'xcross'>, TrainerCase[]> = {
  oll: hydrate(OLL_57),
  pll: hydrate(PLL_21),
  zbls: hydrate(zblsRaw as AlgCaseEntry[]),
  zbll: hydrate(zbllRaw as AlgCaseEntry[]),
};

export function getGroupsForMode(mode: Exclude<TrainerMode, 'xcross'>): { group: string; count: number }[] {
  const map = new Map<string, number>();
  for (const c of CASE_BANK[mode]) {
    map.set(c.group, (map.get(c.group) ?? 0) + 1);
  }
  return [...map.entries()].map(([group, count]) => ({ group, count }));
}
