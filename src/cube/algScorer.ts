import { normalizeMoveToken } from './cubeEngine';

export type HandStyle = 'RH' | 'LH' | 'OH';

export interface AlgScore {
  stm: number;
  ergonomicsPenalty: number;
  totalScore: number;
  smoothnessRating: number;
}

const MOVE_COSTS: Record<HandStyle, Record<string, number>> = {
  RH: {
    R: 1.0, U: 1.0, r: 1.1,
    F: 1.35, D: 1.35, M: 1.3, f: 1.4, S: 1.45,
    L: 1.65, l: 1.7, u: 1.6,
    d: 2.0, B: 3.4, b: 3.3, E: 4.0,
    x: 3.6, y: 3.8, z: 4.2,
  },
  LH: {
    L: 1.0, U: 1.0, l: 1.1,
    F: 1.35, D: 1.35, M: 1.3, f: 1.4, S: 1.45,
    R: 1.65, r: 1.7, u: 1.6,
    d: 2.0, B: 3.4, b: 3.3, E: 4.0,
    x: 3.6, y: 3.8, z: 4.2,
  },
  OH: {
    R: 1.0, U: 1.0, L: 1.35, r: 1.4, l: 1.5,
    D: 1.85, u: 1.9, d: 2.3,
    F: 2.5, f: 2.6, M: 2.9, S: 3.2,
    B: 3.8, b: 3.8, E: 4.4,
    x: 2.6, y: 3.2, z: 2.8,
  },
};

const STYLE_TRIGGERS: Record<HandStyle, string[]> = {
  RH: [
    "R U R' U'", "R' U' R U", "R U' R'", "R U R'", "R' U R", "R' U' R",
    "R U2 R'", "R' U2 R", "R' F R F'", "F R' F' R", "r U R' U'",
    "M2 U", "M2 U'", "M' U", "M' U'", "R2 D", "R2 D'", "D R' U", "D' R U'",
  ],
  LH: [
    "L' U' L U", "L U L' U'", "L' U L", "L' U' L", "L U' L'", "L U L'",
    "L' U2 L", "L U2 L'", "L F' L' F", "F' L F L'", "l' U' L U",
    "M2 U", "M2 U'", "M' U", "M' U'", "L2 D'", "L2 D", "D' L U'", "D L' U",
  ],
  OH: [
    "R U R' U'", "R U' R'", "R U R'", "R U2 R'", "R' U' R", "R' U R",
    "R' U2 R", "R U R' U R U2 R'", "R' U' R U' R' U2 R", "L' U' L U",
  ],
};

export function scoreAlgorithm(rawAlg: string, style: HandStyle = 'RH'): AlgScore {
  const tokens = rawAlg
    .trim()
    .split(/\s+/)
    .map(normalizeMoveToken)
    .filter((m): m is string => Boolean(m));

  if (tokens.length === 0) {
    return { stm: 99, ergonomicsPenalty: 999, totalScore: 9999, smoothnessRating: 0 };
  }

  const moveCost = MOVE_COSTS[style];
  const triggers = STYLE_TRIGGERS[style];

  let stm = 0;
  let penalty = 0;
  const facesUsed = new Set<string>();

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const base = tok[0];
    const isRot = base === 'x' || base === 'y' || base === 'z';
    const isDouble = tok.endsWith('2');

    if (!isRot) {
      stm++;
      facesUsed.add(base.toUpperCase());
    }

    const edgeRotDiscount = isRot && (i === 0 || i === tokens.length - 1) ? 0.55 : 1.0;
    penalty += (moveCost[base] ?? 2.5) * edgeRotDiscount;

    if (isDouble) {
      if (base === 'B' || base === 'b' || base === 'E') penalty += 2.2;
      else if (base === 'F' || base === 'f' || base === 'S') penalty += style === 'OH' ? 1.5 : 0.9;
      else if (base === 'L' || base === 'l') penalty += style === 'LH' ? 0.15 : 0.6;
      else if (base === 'R' || base === 'r') penalty += style === 'LH' ? 0.6 : 0.15;
      else penalty += 0.15;
    }

    if (i > 0) {
      const prev = tokens[i - 1][0];
      if ((prev === 'R' && base === 'L') || (prev === 'L' && base === 'R')) penalty += style === 'OH' ? 2.4 : 1.4;
      if ((prev === 'F' && base === 'B') || (prev === 'B' && base === 'F')) penalty += 2.0;
      if ((prev === 'F' && base === 'D') || (prev === 'D' && base === 'F')) penalty += 1.2;
      if ((prev === 'B' && base === 'D') || (prev === 'D' && base === 'B')) penalty += 2.0;
      if ((prev === 'L' && base === 'D') || (prev === 'D' && base === 'L')) penalty += 1.1;
      if ((prev === 'r' && base === 'F') || (prev === 'F' && base === 'r')) penalty += 0.4;
    }
  }

  if (facesUsed.size <= 2) penalty -= style === 'OH' ? 5.0 : 3.5;
  else if (facesUsed.size === 3) penalty -= 1.2;
  else penalty += (facesUsed.size - 3) * (style === 'OH' ? 3.2 : 2.4);

  const joined = tokens.join(' ');
  for (const trig of triggers) {
    if (joined.includes(trig)) penalty -= 0.75;
  }

  const avgMoveFriction = Math.max(0.4, penalty / Math.max(1, stm));
  const totalScore = avgMoveFriction * 18 + Math.max(0, penalty) * 0.35 + stm * 0.45;
  const smoothnessRating = Math.max(10, Math.min(100, Math.round(108 - avgMoveFriction * 24)));

  return { stm, ergonomicsPenalty: Number(avgMoveFriction.toFixed(2)), totalScore, smoothnessRating };
}
