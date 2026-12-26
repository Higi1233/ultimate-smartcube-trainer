export type OrientationMode = 'white-bottom' | 'white-top';

export interface OrientationSpec {
  id: OrientationMode;
  topColor: 'Yellow' | 'White';
  bottomColor: 'White' | 'Yellow';
  frontColor: 'Green';
  topHex: string;
  bottomHex: string;
  frontHex: string;
  slotPairs: Record<'BL' | 'BR' | 'FL' | 'FR', string>;
}

export const ORIENTATION_SPECS: Record<OrientationMode, OrientationSpec> = {
  'white-bottom': {
    id: 'white-bottom',
    topColor: 'Yellow',
    bottomColor: 'White',
    frontColor: 'Green',
    topHex: '#facc15',
    bottomHex: '#f8fafc',
    frontHex: '#22c55e',
    slotPairs: { BL: 'B-R', BR: 'B-O', FL: 'G-R', FR: 'G-O' },
  },
  'white-top': {
    id: 'white-top',
    topColor: 'White',
    bottomColor: 'Yellow',
    frontColor: 'Green',
    topHex: '#f8fafc',
    bottomHex: '#facc15',
    frontHex: '#22c55e',
    slotPairs: { BL: 'B-O', BR: 'B-R', FL: 'G-O', FR: 'G-R' },
  },
};

export const SOLVED_FACELETS =
  'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

const MOVE_CYCLES: Record<string, number[][]> = {
  U: [[0,2,8,6], [1,5,7,3], [18,36,45,9], [19,37,46,10], [20,38,47,11]],
  D: [[27,29,35,33], [28,32,34,30], [24,15,51,42], [25,16,52,43], [26,17,53,44]],
  R: [[9,11,17,15], [10,14,16,12], [20,2,51,29], [23,5,48,32], [26,8,45,35]],
  L: [[36,38,44,42], [37,41,43,39], [0,18,27,53], [3,21,30,50], [6,24,33,47]],
  F: [[18,20,26,24], [19,23,25,21], [6,9,29,44], [7,12,28,41], [8,15,27,38]],
  B: [[45,47,53,51], [46,50,52,48], [2,36,33,17], [1,39,34,14], [0,42,35,11]],
};

const CW = [6, 3, 0, 7, 4, 1, 8, 5, 2];
const CCW = [2, 5, 8, 1, 4, 7, 0, 3, 6];
const R180 = [8, 7, 6, 5, 4, 3, 2, 1, 0];

function mapFace(src: string, dst: string[], fromOff: number, toOff: number, perm?: number[]) {
  for (let i = 0; i < 9; i++) {
    dst[toOff + i] = src[fromOff + (perm ? perm[i] : i)];
  }
}

export function rotateX(f: string): string {
  const out = new Array<string>(54);
  mapFace(f, out, 18, 0);
  mapFace(f, out, 27, 18);
  mapFace(f, out, 0, 45, R180);
  mapFace(f, out, 45, 27, R180);
  mapFace(f, out, 9, 9, CW);
  mapFace(f, out, 36, 36, CCW);
  return out.join('');
}

export function rotateY(f: string): string {
  const out = new Array<string>(54);
  mapFace(f, out, 0, 0, CW);
  mapFace(f, out, 27, 27, CCW);
  mapFace(f, out, 18, 36);
  mapFace(f, out, 36, 45);
  mapFace(f, out, 45, 9);
  mapFace(f, out, 9, 18);
  return out.join('');
}

export function rotateZ(f: string): string {
  const out = new Array<string>(54);
  mapFace(f, out, 36, 0, CW);
  mapFace(f, out, 0, 9, CW);
  mapFace(f, out, 9, 27, CW);
  mapFace(f, out, 27, 36, CW);
  mapFace(f, out, 18, 18, CW);
  mapFace(f, out, 45, 45, CCW);
  return out.join('');
}

function applyOuterQuarter(facelets: string, face: string, turns: number): string {
  const cycles = MOVE_CYCLES[face];
  if (!cycles) return facelets;
  let cur = facelets.split('');
  const count = ((turns % 4) + 4) % 4;
  for (let t = 0; t < count; t++) {
    const next = [...cur];
    for (const [a, b, c, d] of cycles) {
      next[b] = cur[a];
      next[c] = cur[b];
      next[d] = cur[c];
      next[a] = cur[d];
    }
    cur = next;
  }
  return cur.join('');
}

function applySingleAtomic(f: string, base: string): string {
  switch (base) {
    case 'U': case 'D': case 'R': case 'L': case 'F': case 'B':
      return applyOuterQuarter(f, base, 1);
    case 'x': return rotateX(f);
    case 'y': return rotateY(f);
    case 'z': return rotateZ(f);
    case 'r': return rotateX(applyOuterQuarter(f, 'L', 1));
    case 'l': return rotateX(rotateX(rotateX(applyOuterQuarter(f, 'R', 1))));
    case 'u': return rotateY(applyOuterQuarter(f, 'D', 1));
    case 'd': return rotateY(rotateY(rotateY(applyOuterQuarter(f, 'U', 1))));
    case 'f': return rotateZ(applyOuterQuarter(f, 'B', 1));
    case 'b': return rotateZ(rotateZ(rotateZ(applyOuterQuarter(f, 'F', 1))));
    case 'M': return rotateX(rotateX(rotateX(applyOuterQuarter(applyOuterQuarter(f, 'R', 1), 'L', 3))));
    case 'E': return rotateY(rotateY(rotateY(applyOuterQuarter(applyOuterQuarter(f, 'U', 1), 'D', 3))));
    case 'S': return rotateZ(applyOuterQuarter(applyOuterQuarter(f, 'F', 3), 'B', 1));
    default: return f;
  }
}

export function normalizeMoveToken(raw: string): string | null {
  const cleaned = raw.replace(/[()[\],]/g, '').replace(/’/g, "'").trim();
  if (!cleaned) return null;
  const m = cleaned.match(/^([URFDLBMSExyzurfdlb])w?(2'|2|')?$/);
  if (!m) return null;
  let base = m[1];
  if (cleaned.includes('w') && /[URFDLB]/.test(base)) base = base.toLowerCase();
  const suf = m[2] === "2'" ? '2' : (m[2] ?? '');
  return `${base}${suf}`;
}

export function applyMove(facelets: string, move: string): string {
  const norm = normalizeMoveToken(move);
  if (!norm) return facelets;
  const base = norm[0];
  const suf = norm.slice(1);
  const reps = suf === "'" ? 3 : suf === '2' ? 2 : 1;
  let cur = facelets;
  for (let i = 0; i < reps; i++) {
    cur = applySingleAtomic(cur, base);
  }
  return cur;
}

export function applyAlg(facelets: string, alg: string): string {
  return alg
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .reduce((state, mv) => applyMove(state, mv), facelets);
}

export function invertMove(move: string): string {
  if (move.endsWith("'")) return move.slice(0, -1);
  if (move.endsWith('2')) return move;
  return `${move}'`;
}

export function invertAlg(alg: string): string {
  return alg
    .trim()
    .split(/\s+/)
    .map(normalizeMoveToken)
    .filter((m): m is string => Boolean(m))
    .reverse()
    .map(invertMove)
    .join(' ');
}

// Re-orients a 54-char cube state so centers match standard U,R,F,D,L,B (required for Kociemba chaining)
export function alignCentersToSolved(facelets: string): string {
  const candidates: string[] = [];
  let base = facelets;
  const bases = [
    base,
    rotateX(base),
    rotateX(rotateX(base)),
    rotateX(rotateX(rotateX(base))),
    rotateZ(base),
    rotateZ(rotateZ(rotateZ(base))),
  ];
  for (const b of bases) {
    let cur = b;
    for (let i = 0; i < 4; i++) {
      candidates.push(cur);
      cur = rotateY(cur);
    }
  }
  const matched = candidates.find(
    (c) => c[4] === 'U' && c[13] === 'R' && c[22] === 'F' && c[31] === 'D' && c[40] === 'L' && c[49] === 'B'
  );
  return matched ?? facelets;
}

// Converts an arbitrary user-orientation alg (including r/f/M/S/x/y/z) into the GAN hardware facelets
export function targetHardwareFromUserAlg(
  userAlgFromSolved: string,
  orientation: OrientationMode
): string {
  const userState = alignCentersToSolved(applyAlg(SOLVED_FACELETS, userAlgFromSolved));
  if (orientation === 'white-top') return userState;
  // Remap sticker labels & faces via z2 so user White-bottom aligns with GAN White-top core
  const z2State = rotateZ(rotateZ(userState));
  const labelSwap: Record<string, string> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'F', B: 'B' };
  return z2State
    .split('')
    .map((ch) => labelSwap[ch] ?? ch)
    .join('');
}

export function assertGreenFrontReference(orientedFacelets: string): string {
  const topCenter = orientedFacelets[4];
  const bottomCenter = orientedFacelets[31];
  const frontCenter = orientedFacelets[22];
  const isWhiteYellowAxis =
    (topCenter === 'U' || topCenter === 'D') &&
    (bottomCenter === 'U' || bottomCenter === 'D');

  if (isWhiteYellowAxis && frontCenter !== 'F') {
    throw new Error(
      `Green-front invariant violated: expected 'F' (Green) in front, got '${frontCenter}'.`
    );
  }
  return orientedFacelets;
}

export function getOrientedFacelets(
  hardwareFacelets: string,
  orientation: OrientationMode,
  colorNeutral: boolean
): string[] {
  const x1 = rotateX(hardwareFacelets);
  const x2 = rotateX(x1);
  const x3 = rotateX(x2);
  const z1 = rotateZ(hardwareFacelets);
  const z2 = rotateZ(z1);
  const z3 = rotateZ(z2);

  if (colorNeutral) {
    return [
      assertGreenFrontReference(hardwareFacelets),
      assertGreenFrontReference(z2),
      x1,
      x3,
      z1,
      z3,
    ];
  }

  const oriented = orientation === 'white-bottom' ? z2 : hardwareFacelets;
  return [assertGreenFrontReference(oriented)];
}

const Z2_FACE_MAP: Record<string, string> = {
  U: 'D', D: 'U', R: 'L', L: 'R', F: 'F', B: 'B',
};

export function remapMoveForOrientation(move: string, orientation: OrientationMode): string {
  if (orientation === 'white-top') return move;
  const face = Z2_FACE_MAP[move[0]] || move[0];
  return face + move.slice(1);
}

export interface QueueMove {
  move: string;
  isRecovery?: boolean;
}

export function advanceScrambleQueue(queue: QueueMove[], userMove: string): QueueMove[] {
  if (queue.length === 0) return queue;
  const [head, ...rest] = queue;
  const targetFace = head.move[0];
  const userFace = userMove[0];

  if (head.move === userMove) return rest;
  if (head.move.endsWith('2') && targetFace === userFace) {
    return [{ move: userMove, isRecovery: head.isRecovery }, ...rest];
  }
  if (head.isRecovery && targetFace === userFace && invertMove(head.move) === userMove) {
    return [{ move: `${targetFace}2`, isRecovery: true }, ...rest];
  }
  return [{ move: invertMove(userMove), isRecovery: true }, ...queue];
}

export function pushCompressedMove(moves: string[], nextMove: string): string[] {
  const out = [...moves];
  if (out.length === 0) return [nextMove];

  const prev = out[out.length - 1];
  const prevFace = prev[0];
  const nextFace = nextMove[0];

  if (prevFace !== nextFace) {
    out.push(nextMove);
    return out;
  }

  const toTurns = (m: string) => (m.endsWith("'") ? 3 : m.endsWith('2') ? 2 : 1);
  const combined = (toTurns(prev) + toTurns(nextMove)) % 4;
  out.pop();
  if (combined === 1) out.push(prevFace);
  else if (combined === 2) out.push(`${prevFace}2`);
  else if (combined === 3) out.push(`${prevFace}'`);
  return out;
}
