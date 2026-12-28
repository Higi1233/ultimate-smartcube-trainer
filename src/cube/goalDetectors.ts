export type TrainerMode = 'cross' | 'xcross' | 'zbls' | 'oll' | 'pll' | 'zbll';

const CROSS_EDGES: [number, number, number][] = [
  [28, 25, 22],
  [32, 16, 13],
  [34, 52, 49],
  [30, 43, 40],
];

const F2L_SLOTS = {
  FR: { corner: [[29, 31], [26, 22], [15, 13]], edge: [[23, 22], [12, 13]] },
  FL: { corner: [[27, 31], [24, 22], [44, 40]], edge: [[21, 22], [41, 40]] },
  BR: { corner: [[35, 31], [51, 49], [17, 13]], edge: [[48, 49], [14, 13]] },
  BL: { corner: [[33, 31], [53, 49], [42, 40]], edge: [[50, 49], [39, 40]] },
} as const;

export type SlotKey = keyof typeof F2L_SLOTS;

export const isCrossSolved = (f: string): boolean =>
  CROSS_EDGES.every(([dIdx, sideIdx, centerIdx]) => f[dIdx] === f[31] && f[sideIdx] === f[centerIdx]);

const isSlotSolved = (f: string, slot: SlotKey): boolean => {
  const { corner, edge } = F2L_SLOTS[slot];
  return (
    corner.every(([idx, c]) => f[idx] === f[c]) &&
    edge.every(([idx, c]) => f[idx] === f[c])
  );
};

const isF2LSolved = (f: string): boolean =>
  isCrossSolved(f) && (['FR', 'FL', 'BR', 'BL'] as SlotKey[]).every((s) => isSlotSolved(f, s));

const isLLEdgesOriented = (f: string): boolean =>
  [1, 3, 5, 7].every((i) => f[i] === f[4]);

const isOLLSolved = (f: string): boolean =>
  [0, 1, 2, 3, 5, 6, 7, 8].every((i) => f[i] === f[4]);

const isLLPermuted = (f: string, strictAUF: boolean): boolean => {
  if (!isOLLSolved(f)) return false;
  const rows = [[9, 10, 11, 13], [18, 19, 20, 22], [36, 37, 38, 40], [45, 46, 47, 49]];
  return strictAUF
    ? rows.every(([a, b, c, center]) => f[a] === f[center] && f[b] === f[center] && f[c] === f[center])
    : rows.every(([a, b, c]) => f[a] === f[b] && f[b] === f[c]);
};

export function checkGoal(
  f: string,
  mode: TrainerMode,
  opts: { targetSlot?: SlotKey | 'ANY'; strictAUF?: boolean } = {}
): boolean {
  switch (mode) {
    case 'cross':
      return isCrossSolved(f);
    case 'xcross': {
      if (!isCrossSolved(f)) return false;
      if (!opts.targetSlot || opts.targetSlot === 'ANY') {
        return (['FR', 'FL', 'BR', 'BL'] as SlotKey[]).some((s) => isSlotSolved(f, s));
      }
      return isSlotSolved(f, opts.targetSlot);
    }
    case 'zbls':
      return isF2LSolved(f) && isLLEdgesOriented(f);
    case 'oll':
      return isF2LSolved(f) && isOLLSolved(f);
    case 'pll':
    case 'zbll':
      return isF2LSolved(f) && isLLPermuted(f, Boolean(opts.strictAUF));
  }
}
