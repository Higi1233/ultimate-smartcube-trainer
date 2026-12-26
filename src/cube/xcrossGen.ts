import { applyAlg, applyMove, invertAlg, SOLVED_FACELETS } from './cubeEngine';
import { checkGoal, type SlotKey } from './goalDetectors';

export type TargetSlotOption = SlotKey | 'ANY';

const SLOTS: SlotKey[] = ['FR', 'FL', 'BR', 'BL'];

const SLOT_TRIGGERS: Record<SlotKey, string[]> = {
  FR: ["R U R'", "R U' R'", "R U2 R'", "F' U' F", "F' U F", "F' U2 F"],
  FL: ["L' U' L", "L' U L", "L' U2 L", "F U F'", "F U' F'", "F U2 F'"],
  BR: ["R' U' R", "R' U R", "R' U2 R", "B U B'", "B U' B'", "B U2 B'"],
  BL: ["L U L'", "L U' L'", "L U2 L'", "B' U' B", "B' U B", "B' U2 B"],
};

const U_MOVES = ['U', "U'", 'U2'];
const ALL_FACES = ['U', 'D', 'R', 'L', 'F', 'B'];
const OPPOSITE: Record<string, string> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };
const SUFFIXES = ['', "'", '2'];
const ALL_18_MOVES = ALL_FACES.flatMap((f) => SUFFIXES.map((s) => `${f}${s}`));

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function hasSolutionWithinDepth(
  state: string,
  slot: SlotKey,
  maxDepth: number,
  lastFace = '',
  prevFace = ''
): boolean {
  if (checkGoal(state, 'xcross', { targetSlot: slot })) return true;
  if (maxDepth === 0) return false;
  for (const mv of ALL_18_MOVES) {
    const f = mv[0];
    if (f === lastFace) continue;
    if (OPPOSITE[f] === lastFace && f === prevFace) continue;
    if (hasSolutionWithinDepth(applyMove(state, mv), slot, maxDepth - 1, f, lastFace)) return true;
  }
  return false;
}

export interface GeneratedXCross {
  slot: SlotKey;
  depth: number;
  setupFromSolved: string;
  referenceSolution: string;
}

export function generateXCross(depth: number, slotOption: TargetSlotOption): GeneratedXCross {
  const clampedDepth = Math.max(1, Math.min(8, Math.round(depth)));
  const slot: SlotKey = slotOption === 'ANY' ? pick(SLOTS) : slotOption;
  const otherSlots = SLOTS.filter((s) => s !== slot);

  for (let attempt = 0; attempt < 50; attempt++) {
    const bgMoves: string[] = [];
    for (let i = 0; i < 16; i++) {
      bgMoves.push(pick(U_MOVES));
      bgMoves.push(pick(SLOT_TRIGGERS[pick(otherSlots)]));
    }
    bgMoves.push(pick(U_MOVES));
    const baseAlg = bgMoves.join(' ');
    const baseState = applyAlg(SOLVED_FACELETS, baseAlg);

    const scrambleMoves: string[] = [];
    let curState = baseState;
    let prevFace = '';
    let prevPrevFace = '';

    for (let step = 0; step < clampedDepth; step++) {
      const candidates = ALL_FACES.filter((f) => {
        if (step === 0 && f === 'U') return false;
        if (f === prevFace) return false;
        if (OPPOSITE[f] === prevFace && f === prevPrevFace) return false;
        return true;
      });
      const face = pick(candidates);
      const mv = `${face}${pick(SUFFIXES)}`;
      scrambleMoves.push(mv);
      curState = applyMove(curState, mv);
      prevPrevFace = prevFace;
      prevFace = face;
    }

    if (checkGoal(curState, 'xcross', { targetSlot: slot })) continue;
    // Strictly guarantee exact optimal depth for 1..4 moves (fast pruned search)
    if (clampedDepth <= 4 && hasSolutionWithinDepth(curState, slot, clampedDepth - 1)) continue;

    const scrambleStr = scrambleMoves.join(' ');
    return {
      slot,
      depth: clampedDepth,
      setupFromSolved: `${baseAlg} ${scrambleStr}`,
      referenceSolution: invertAlg(scrambleStr),
    };
  }

  const fallback = "F R U' R' D2 F'".split(' ').slice(0, clampedDepth).join(' ');
  return {
    slot,
    depth: clampedDepth,
    setupFromSolved: fallback,
    referenceSolution: invertAlg(fallback),
  };
}
