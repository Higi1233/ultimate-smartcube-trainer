import type { TrainerMode } from './goalDetectors';
import { OLL_57, PLL_21, type AlgCaseEntry } from './ollPllData';
import zbllRaw from '../data/zbll.json';
import zblsRaw from '../data/zbls.json';
import { invertAlg } from './cubeEngine';
import { scoreAlgorithm, type HandStyle } from './algScorer';

export type AlgMode = Exclude<TrainerMode, 'cross' | 'xcross'>;

export interface TrainerCase {
  id: string;
  name: string;
  group: string;
  setup: string;
  hint: string;
  alt?: string;
  stm: number;
  smoothness: number;
}

// Curated Beginner 2-Look OLL (3 Edge Orientation + 7 OCLL) and 2-Look PLL (2 Corner + 4 Edge)
export const BEGINNER_PRESETS: Partial<Record<AlgMode, { label: string; ids: Set<string> }>> = {
  oll: {
    label: '2-Look OLL (10)',
    ids: new Set([
      'oll-45', 'oll-44', 'oll-2',
      'oll-21', 'oll-22', 'oll-23', 'oll-24', 'oll-25', 'oll-26', 'oll-27',
    ]),
  },
  pll: {
    label: '2-Look PLL (6)',
    ids: new Set(['pll-t', 'pll-y', 'pll-ua', 'pll-ub', 'pll-h', 'pll-z']),
  },
};

function hydrate(entries: AlgCaseEntry[]): TrainerCase[] {
  return entries.map((e) => {
    const s = scoreAlgorithm(e.alg, 'RH');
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

export const CASE_BANK: Record<AlgMode, TrainerCase[]> = {
  oll: hydrate(OLL_57),
  pll: hydrate(PLL_21),
  zbls: hydrate(zblsRaw as AlgCaseEntry[]),
  zbll: hydrate(zbllRaw as AlgCaseEntry[]),
};

// Re-ranks primary vs. alt algorithm dynamically for Right-Handed, Left-Handed, or One-Handed style
export function getStyledCase(c: TrainerCase, style: HandStyle): TrainerCase {
  const primaryScore = scoreAlgorithm(c.hint, style);
  if (!c.alt) {
    return { ...c, stm: primaryScore.stm, smoothness: primaryScore.smoothnessRating };
  }
  const altScore = scoreAlgorithm(c.alt, style);
  if (altScore.totalScore < primaryScore.totalScore) {
    return {
      ...c,
      hint: c.alt,
      alt: c.hint,
      stm: altScore.stm,
      smoothness: altScore.smoothnessRating,
    };
  }
  return { ...c, stm: primaryScore.stm, smoothness: primaryScore.smoothnessRating };
}

export function getGroupsForMode(mode: AlgMode): { group: string; count: number }[] {
  const map = new Map<string, number>();
  for (const c of CASE_BANK[mode]) {
    map.set(c.group, (map.get(c.group) ?? 0) + 1);
  }
  return [...map.entries()].map(([group, count]) => ({ group, count }));
}
