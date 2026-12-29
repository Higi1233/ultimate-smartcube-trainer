import {
  applyAlg,
  applyMove,
  getOrientedFacelets,
  SOLVED_FACELETS,
  type OrientationMode,
} from './cubeEngine';
import { checkGoal, isCrossSolved } from './goalDetectors';
import { CASE_BANK, getStyledCase, type AlgMode, type TrainerCase } from './cases';
import type { HandStyle } from './algScorer';
import type { CaseProgress } from './algLearn';

export type SmartSetupKind = 'self' | 'partner' | 'inverse';

export interface SmartSetupPlan {
  kind: SmartSetupKind;
  alg: string;
  targetSig: string;
  setupCase: TrainerCase | null;
  label: string;
}

const U_LAYER_INDICES = [
  0, 1, 2, 3, 4, 5, 6, 7, 8,
  9, 10, 11,
  18, 19, 20,
  36, 37, 38,
  45, 46, 47,
];

const F2L_SLOTS = {
  FR: { corner: [[29, 31], [26, 22], [15, 13]], edge: [[23, 22], [12, 13]] },
  FL: { corner: [[27, 31], [24, 22], [44, 40]], edge: [[21, 22], [41, 40]] },
  BR: { corner: [[35, 31], [51, 49], [17, 13]], edge: [[48, 49], [14, 13]] },
  BL: { corner: [[33, 31], [53, 49], [42, 40]], edge: [[50, 49], [39, 40]] },
} as const;

const ZBLS_CORNERS: [number, number, number][] = [
  [8, 20, 9],
  [6, 38, 18],
  [2, 11, 45],
  [0, 47, 36],
  [29, 15, 26],
];

const ZBLS_EDGES: [number, number][] = [
  [7, 19],
  [5, 10],
  [1, 46],
  [3, 37],
  [23, 12],
];

function isSlotSolved(f: string, slot: keyof typeof F2L_SLOTS): boolean {
  const { corner, edge } = F2L_SLOTS[slot];
  return (
    corner.every(([idx, c]) => f[idx] === f[c]) &&
    edge.every(([idx, c]) => f[idx] === f[c])
  );
}

function hasF2LSolved(f: string): boolean {
  return (
    isCrossSolved(f) &&
    isSlotSolved(f, 'FR') &&
    isSlotSolved(f, 'FL') &&
    isSlotSolved(f, 'BR') &&
    isSlotSolved(f, 'BL')
  );
}

function hasZBLSBaseSolved(f: string): boolean {
  return (
    isCrossSolved(f) &&
    isSlotSolved(f, 'FL') &&
    isSlotSolved(f, 'BR') &&
    isSlotSolved(f, 'BL')
  );
}

// U-AUF-invariant OLL orientation signature (completely independent of PLL permutation)
function computeOLLSig(f: string): string {
  const cU = f[4];
  let cur = f;
  let best = '';
  for (let k = 0; k < 4; k++) {
    let s = '';
    for (let i = 0; i < U_LAYER_INDICES.length; i++) {
      s += cur[U_LAYER_INDICES[i]] === cU ? '1' : '0';
    }
    if (best === '' || s < best) best = s;
    cur = applyMove(cur, 'U');
  }
  return best;
}

// Exact 16-way (pre-AUF x post-AUF) canonical signature for PLL and ZBLL
function computeLLFullSig(f: string): string {
  const cU = f[4];
  const sides = [f[22], f[13], f[49], f[40]]; // F, R, B, L centers
  let cur = f;
  let best = '';
  for (let k = 0; k < 4; k++) {
    for (let shift = 0; shift < 4; shift++) {
      let s = '';
      for (let i = 0; i < U_LAYER_INDICES.length; i++) {
        const ch = cur[U_LAYER_INDICES[i]];
        if (ch === cU) {
          s += 'U';
        } else {
          const idx = sides.indexOf(ch);
          s += idx >= 0 ? String((idx + shift) % 4) : '?';
        }
      }
      if (best === '' || s < best) best = s;
    }
    cur = applyMove(cur, 'U');
  }
  return best;
}

// Exact ZBLS signature: FR corner pos+twist, FR edge pos+flip, and LL edge orientation
function computeZBLSSig(f: string): string {
  const cU = f[4];
  const cD = f[31];
  const cF = f[22];
  const cR = f[13];

  let cTag = 'x';
  for (let i = 0; i < ZBLS_CORNERS.length; i++) {
    const [a, b, c] = ZBLS_CORNERS[i];
    const cols = [f[a], f[b], f[c]];
    if (cols.includes(cD) && cols.includes(cF) && cols.includes(cR)) {
      cTag = `${i}:${cols.indexOf(cD)}`;
      break;
    }
  }

  let eTag = 'x';
  for (let i = 0; i < ZBLS_EDGES.length; i++) {
    const [a, b] = ZBLS_EDGES[i];
    const cols = [f[a], f[b]];
    if (cols.includes(cF) && cols.includes(cR)) {
      eTag = `${i}:${cols.indexOf(cF)}`;
      break;
    }
  }

  const uEo = [7, 5, 1, 3].map((idx) => (f[idx] === cU ? '1' : '0')).join('');
  const frEo = f[23] === cU ? 'F' : f[12] === cU ? 'R' : '0';
  return `${cTag}|${eTag}|${uEo}|${frEo}`;
}

// U-AUF-invariant F2L FR-slot signature (independent of Last Layer)
function computeF2LSig(f: string): string {
  const cD = f[31];
  const cF = f[22];
  const cR = f[13];
  let cur = f;
  let best = '';

  for (let k = 0; k < 4; k++) {
    let cTag = 'x';
    for (let i = 0; i < ZBLS_CORNERS.length; i++) {
      const [a, b, c] = ZBLS_CORNERS[i];
      const cols = [cur[a], cur[b], cur[c]];
      if (cols.includes(cD) && cols.includes(cF) && cols.includes(cR)) {
        cTag = `${i}:${cols.indexOf(cD)}`;
        break;
      }
    }
    let eTag = 'x';
    for (let i = 0; i < ZBLS_EDGES.length; i++) {
      const [a, b] = ZBLS_EDGES[i];
      const cols = [cur[a], cur[b]];
      if (cols.includes(cF) && cols.includes(cR)) {
        eTag = `${i}:${cols.indexOf(cF)}`;
        break;
      }
    }
    const sig = `${cTag}|${eTag}`;
    if (best === '' || sig < best) best = sig;
    cur = applyMove(cur, 'U');
  }
  return best;
}

function computeOrientedSig(f: string, mode: AlgMode): string | null {
  if (mode === 'f2l') {
    if (!hasZBLSBaseSolved(f)) return null;
    return computeF2LSig(f);
  }
  if (mode === 'zbls') {
    if (!hasZBLSBaseSolved(f)) return null;
    return computeZBLSSig(f);
  }
  if (!hasF2LSolved(f)) return null;
  if (mode === 'oll') return computeOLLSig(f);
  return computeLLFullSig(f);
}

export function getCaseSignature(facelets: string, mode: AlgMode): string | null {
  const all24 = getOrientedFacelets(facelets, 'white-bottom', true);
  if (mode === 'f2l' || mode === 'zbls') {
    const exact = all24.find((f) => f[31] === 'D' && f[22] === 'F' && hasZBLSBaseSolved(f));
    if (exact) return mode === 'f2l' ? computeF2LSig(exact) : computeZBLSSig(exact);
    const anyMatch = all24.find((f) => hasZBLSBaseSolved(f));
    return anyMatch ? (mode === 'f2l' ? computeF2LSig(anyMatch) : computeZBLSSig(anyMatch)) : null;
  }

  // Prefer an orientation where F2L is solved and the target goal is not trivially solved
  const unsolvedMatch = all24.find((f) => hasF2LSolved(f) && !checkGoal(f, mode, { strictAUF: false }));
  if (unsolvedMatch) return computeOrientedSig(unsolvedMatch, mode);
  const fallback = all24.find((f) => hasF2LSolved(f));
  return fallback ? computeOrientedSig(fallback, mode) : null;
}

// Checks whether the physical cube (in the user's current hold orientation) is ready for a smart alg setup
export function isGoalSolvedForSetup(
  hardwareFacelets: string,
  orientation: OrientationMode,
  mode: AlgMode
): boolean {
  const display = getOrientedFacelets(hardwareFacelets, orientation, false)[0];
  return checkGoal(display, mode, { strictAUF: false });
}

// Detects the exact moment the smart cube enters the target case pattern (across all 24 orientations)
export function matchesTargetPattern(
  hardwareFacelets: string,
  orientation: OrientationMode,
  mode: AlgMode,
  targetSig: string
): boolean {
  if (!targetSig) return false;
  const all24 = getOrientedFacelets(hardwareFacelets, orientation, true);
  for (const f of all24) {
    const sig = computeOrientedSig(f, mode);
    if (sig === targetSig) return true;
  }
  return false;
}

interface AlgGraphCache {
  targetSigs: Map<string, string>;
  sigToProducers: Map<string, TrainerCase[]>;
}

const graphCache = new Map<string, AlgGraphCache>();

export function invalidateAlgGraphCache() {
  graphCache.clear();
}

function getAlgGraph(mode: AlgMode, style: HandStyle): AlgGraphCache {
  const key = `${mode}:${style}`;
  const cached = graphCache.get(key);
  if (cached) return cached;

  const targetSigs = new Map<string, string>();
  const sigToProducers = new Map<string, TrainerCase[]>();

  const styledList = CASE_BANK[mode].map((c) => getStyledCase(c, style));
  for (const c of styledList) {
    const setupState = applyAlg(SOLVED_FACELETS, c.setup);
    const tSig = getCaseSignature(setupState, mode);
    if (tSig) targetSigs.set(c.id, tSig);

    const producedState = applyAlg(SOLVED_FACELETS, c.hint);
    const pSig = getCaseSignature(producedState, mode);
    if (pSig) {
      const arr = sigToProducers.get(pSig) ?? [];
      arr.push(c);
      sigToProducers.set(pSig, arr);
    }
  }

  const built: AlgGraphCache = { targetSigs, sigToProducers };
  graphCache.set(key, built);
  return built;
}

export function getSmartSetupPlan(
  mode: AlgMode,
  targetCase: TrainerCase,
  style: HandStyle,
  masteryMap: Record<string, CaseProgress>
): SmartSetupPlan {
  const graph = getAlgGraph(mode, style);
  const styledTarget = getStyledCase(targetCase, style);
  const targetSig =
    graph.targetSigs.get(targetCase.id) ??
    getCaseSignature(applyAlg(SOLVED_FACELETS, targetCase.setup), mode) ??
    '';

  const producers = targetSig ? graph.sigToProducers.get(targetSig) ?? [] : [];

  // Priority 1: Self-Loop (Order-2 alg — executing it sets itself right back up!)
  const selfMatch = producers.find((p) => p.id === targetCase.id);
  if (selfMatch) {
    return {
      kind: 'self',
      alg: styledTarget.hint,
      targetSig,
      setupCase: styledTarget,
      label: `Self-Loop · ${styledTarget.name}`,
    };
  }

  // Priority 2: Partner Algorithm from the same algset (prefer already-learning/mastered, then smoothest)
  if (producers.length > 0) {
    const ranked = [...producers].sort((a, b) => {
      const aKnown = masteryMap[a.id]?.status ? 1 : 0;
      const bKnown = masteryMap[b.id]?.status ? 1 : 0;
      if (aKnown !== bKnown) return bKnown - aKnown;
      if (b.smoothness !== a.smoothness) return b.smoothness - a.smoothness;
      return a.stm - b.stm;
    });
    const partner = ranked[0];
    return {
      kind: 'partner',
      alg: partner.hint,
      targetSig,
      setupCase: partner,
      label: `Partner Alg · ${partner.name}`,
    };
  }

  // Priority 3: Clean F2L-preserving short inverse (still far shorter & cleaner than Kociemba)
  return {
    kind: 'inverse',
    alg: targetCase.setup,
    targetSig,
    setupCase: null,
    label: 'Clean Inverse Setup',
  };
}
