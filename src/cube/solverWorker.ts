import CubeModule from 'cubejs';

const Cube = (CubeModule as unknown as { default?: typeof CubeModule }).default || CubeModule;

type SlotKey = 'FR' | 'FL' | 'BR' | 'BL';
const SLOTS: SlotKey[] = ['FR', 'FL', 'BR', 'BL'];

const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
const FACES = ['U', 'D', 'R', 'L', 'F', 'B'];
const SUFFIXES = ['', "'", '2'];
const ALL_18_MOVES = FACES.flatMap((f) => SUFFIXES.map((s) => `${f}${s}`));

const MOVE_CYCLES: Record<string, number[][]> = {
  U: [[0,2,8,6], [1,5,7,3], [18,36,45,9], [19,37,46,10], [20,38,47,11]],
  D: [[27,29,35,33], [28,32,34,30], [24,15,51,42], [25,16,52,43], [26,17,53,44]],
  R: [[9,11,17,15], [10,14,16,12], [20,2,51,29], [23,5,48,32], [26,8,45,35]],
  L: [[36,38,44,42], [37,41,43,39], [0,18,27,53], [3,21,30,50], [6,24,33,47]],
  F: [[18,20,26,24], [19,23,25,21], [6,9,29,44], [7,12,28,41], [8,15,27,38]],
  B: [[45,47,53,51], [46,50,52,48], [2,36,33,17], [1,39,34,14], [0,42,35,11]],
};

// 12 edges (24 oriented states) and 8 corners (24 oriented states)
const EDGE_FACELETS: [number, number][] = [
  [7,19], [5,10], [1,46], [3,37],       // UF, UR, UB, UL (0..3)
  [28,25], [32,16], [34,52], [30,43],   // DF, DR, DB, DL (4..7)
  [23,12], [21,41], [48,14], [50,39],   // FR, FL, BR, BL (8..11)
];

const CORNER_FACELETS: [number, number, number][] = [
  [8,20,9], [6,38,18], [2,11,45], [0,47,36],       // UFR, UFL, UBR, UBL (0..3)
  [29,15,26], [27,24,44], [35,51,17], [33,42,53],  // DFR, DFL, DBR, DBL (4..7)
];

const SLOT_PIECES: Record<SlotKey, { cornerIdx: number; edgeIdx: number }> = {
  FR: { cornerIdx: 4, edgeIdx: 8 },
  FL: { cornerIdx: 5, edgeIdx: 9 },
  BR: { cornerIdx: 6, edgeIdx: 10 },
  BL: { cornerIdx: 7, edgeIdx: 11 },
};

const SLOT_TRIGGERS: Record<SlotKey, string[]> = {
  FR: ["R U R'", "R U' R'", "R U2 R'", "F' U' F", "F' U F", "F' U2 F"],
  FL: ["L' U' L", "L' U L", "L' U2 L", "F U F'", "F U' F'", "F U2 F'"],
  BR: ["R' U' R", "R' U R", "R' U2 R", "B U B'", "B U' B'", "B U2 B'"],
  BL: ["L U L'", "L U' L'", "L U2 L'", "B' U' B", "B' U B", "B' U2 B"],
};

function applyOuterMove(facelets: string, move: string): string {
  const face = move[0];
  const suf = move.slice(1);
  const turns = suf === "'" ? 3 : suf === '2' ? 2 : 1;
  const cycles = MOVE_CYCLES[face];
  if (!cycles) return facelets;
  let cur = facelets.split('');
  for (let t = 0; t < turns; t++) {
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

function invertAlg(alg: string): string {
  return alg
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .reverse()
    .map((m) => (m.endsWith("'") ? m.slice(0, -1) : m.endsWith('2') ? m : `${m}'`))
    .join(' ');
}

// Auto-generated transition tables (18 moves x 24 oriented states)
const EDGE_MOVE: number[][] = Array.from({ length: 18 }, () => new Array(24).fill(0));
const CORNER_MOVE: number[][] = Array.from({ length: 18 }, () => new Array(24).fill(0));
const CROSS_DIST = new Uint8Array(24 * 24 * 24 * 24).fill(255);
const PAIR_DIST: Record<SlotKey, Uint8Array> = {
  FR: new Uint8Array(24 * 24).fill(255),
  FL: new Uint8Array(24 * 24).fill(255),
  BR: new Uint8Array(24 * 24).fill(255),
  BL: new Uint8Array(24 * 24).fill(255),
};

let xcrossTablesReady = false;
let kociembaReady = false;

function buildXCrossTables() {
  if (xcrossTablesReady) return;

  // Build exact edge & corner transition tables from applyOuterMove
  for (let m = 0; m < 18; m++) {
    const mv = ALL_18_MOVES[m];
    const moved = applyOuterMove(SOLVED, mv);

    // Map each solved edge/corner to where it lands after mv
    const labeled = Array.from({ length: 54 }, (_, i) => String.fromCharCode(65 + i)).join('');
    const movedLab = applyOuterMove(labeled, mv);

    for (let srcPos = 0; srcPos < 12; srcPos++) {
      const [s0, s1] = EDGE_FACELETS[srcPos];
      const tag0 = labeled[s0];
      const tag1 = labeled[s1];
      for (let dstPos = 0; dstPos < 12; dstPos++) {
        const [d0, d1] = EDGE_FACELETS[dstPos];
        if (movedLab[d0] === tag0 && movedLab[d1] === tag1) {
          EDGE_MOVE[m][srcPos * 2 + 0] = dstPos * 2 + 0;
          EDGE_MOVE[m][srcPos * 2 + 1] = dstPos * 2 + 1;
          break;
        }
        if (movedLab[d0] === tag1 && movedLab[d1] === tag0) {
          EDGE_MOVE[m][srcPos * 2 + 0] = dstPos * 2 + 1;
          EDGE_MOVE[m][srcPos * 2 + 1] = dstPos * 2 + 0;
          break;
        }
      }
    }

    for (let srcPos = 0; srcPos < 8; srcPos++) {
      const [s0, s1, s2] = CORNER_FACELETS[srcPos];
      const t0 = labeled[s0], t1 = labeled[s1], t2 = labeled[s2];
      for (let dstPos = 0; dstPos < 8; dstPos++) {
        const [d0, d1, d2] = CORNER_FACELETS[dstPos];
        const a = movedLab[d0], b = movedLab[d1], c = movedLab[d2];
        if (a === t0 && b === t1 && c === t2) {
          CORNER_MOVE[m][srcPos * 3 + 0] = dstPos * 3 + 0;
          CORNER_MOVE[m][srcPos * 3 + 1] = dstPos * 3 + 1;
          CORNER_MOVE[m][srcPos * 3 + 2] = dstPos * 3 + 2;
          break;
        }
        if (a === t2 && b === t0 && c === t1) {
          CORNER_MOVE[m][srcPos * 3 + 0] = dstPos * 3 + 1;
          CORNER_MOVE[m][srcPos * 3 + 1] = dstPos * 3 + 2;
          CORNER_MOVE[m][srcPos * 3 + 2] = dstPos * 3 + 0;
          break;
        }
        if (a === t1 && b === t2 && c === t0) {
          CORNER_MOVE[m][srcPos * 3 + 0] = dstPos * 3 + 2;
          CORNER_MOVE[m][srcPos * 3 + 1] = dstPos * 3 + 0;
          CORNER_MOVE[m][srcPos * 3 + 2] = dstPos * 3 + 1;
          break;
        }
      }
    }
    void moved;
  }

  // BFS Cross pruning table (DF=4, DR=5, DB=6, DL=7 => oriented states 8, 10, 12, 14)
  const solvedCrossIdx = ((8 * 24 + 10) * 24 + 12) * 24 + 14;
  CROSS_DIST[solvedCrossIdx] = 0;
  const q = new Int32Array(195000);
  let head = 0, tail = 0;
  q[tail++] = solvedCrossIdx;

  while (head < tail) {
    const idx = q[head++];
    const d = CROSS_DIST[idx];
    const e3 = idx % 24;
    const t1 = (idx - e3) / 24;
    const e2 = t1 % 24;
    const t2 = (t1 - e2) / 24;
    const e1 = t2 % 24;
    const e0 = (t2 - e1) / 24;

    for (let m = 0; m < 18; m++) {
      const em = EDGE_MOVE[m];
      const nIdx = ((em[e0] * 24 + em[e1]) * 24 + em[e2]) * 24 + em[e3];
      if (CROSS_DIST[nIdx] === 255) {
        CROSS_DIST[nIdx] = d + 1;
        q[tail++] = nIdx;
      }
    }
  }

  // BFS 1-Slot Pair pruning tables (4 x 576 states)
  for (const slot of SLOTS) {
    const { cornerIdx, edgeIdx } = SLOT_PIECES[slot];
    const table = PAIR_DIST[slot];
    const solvedPair = (cornerIdx * 3) * 24 + (edgeIdx * 2);
    table[solvedPair] = 0;
    const pq = [solvedPair];
    for (let i = 0; i < pq.length; i++) {
      const idx = pq[i];
      const d = table[idx];
      const c = Math.floor(idx / 24);
      const e = idx % 24;
      for (let m = 0; m < 18; m++) {
        const nIdx = CORNER_MOVE[m][c] * 24 + EDGE_MOVE[m][e];
        if (table[nIdx] === 255) {
          table[nIdx] = d + 1;
          pq.push(nIdx);
        }
      }
    }
  }

  xcrossTablesReady = true;
}

const MOVE_FACE_IDX = ALL_18_MOVES.map((m) => FACES.indexOf(m[0]));
const OPP_FACE_IDX = [1, 0, 3, 2, 5, 4];

interface XCrossState {
  e0: number; e1: number; e2: number; e3: number;
  sc: number; se: number;
}

function solveXCrossExact(
  initState: XCrossState,
  slot: SlotKey,
  maxDepth: number,
  maxSolutions: number
): { optimalDepth: number; solutions: string[] } {
  const pairTable = PAIR_DIST[slot];
  const { cornerIdx, edgeIdx } = SLOT_PIECES[slot];
  const targetC = cornerIdx * 3;
  const targetE = edgeIdx * 2;
  const path: number[] = [];
  const solutions: string[] = [];

  function dfs(
    e0: number, e1: number, e2: number, e3: number,
    sc: number, se: number,
    rem: number,
    lastFace: number,
    prevFace: number
  ): void {
    if (solutions.length >= maxSolutions) return;

    const cDist = CROSS_DIST[((e0 * 24 + e1) * 24 + e2) * 24 + e3];
    if (cDist > rem) return;
    const pDist = pairTable[sc * 24 + se];
    if (pDist > rem) return;

    if (rem === 0) {
      if (e0 === 8 && e1 === 10 && e2 === 12 && e3 === 14 && sc === targetC && se === targetE) {
        solutions.push(path.map((m) => ALL_18_MOVES[m]).join(' '));
      }
      return;
    }

    for (let m = 0; m < 18; m++) {
      const f = MOVE_FACE_IDX[m];
      if (f === lastFace) continue;
      if (f === prevFace && OPP_FACE_IDX[f] === lastFace) continue;
      // Canonical order for commuting opposite faces
      if (OPP_FACE_IDX[f] === lastFace && f < lastFace) continue;

      const em = EDGE_MOVE[m];
      path.push(m);
      dfs(em[e0], em[e1], em[e2], em[e3], CORNER_MOVE[m][sc], em[se], rem - 1, f, lastFace);
      path.pop();
      if (solutions.length >= maxSolutions) return;
    }
  }

  for (let d = 0; d <= maxDepth; d++) {
    dfs(initState.e0, initState.e1, initState.e2, initState.e3, initState.sc, initState.se, d, -1, -1);
    if (solutions.length > 0) {
      return { optimalDepth: d, solutions };
    }
  }
  return { optimalDepth: -1, solutions: [] };
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function generateExactXCross(depth: number, slotOption: SlotKey | 'ANY') {
  buildXCrossTables();
  const targetDepth = Math.max(1, Math.min(8, Math.round(depth)));
  const slot: SlotKey = slotOption === 'ANY' ? pick(SLOTS) : slotOption;
  const otherSlots = SLOTS.filter((s) => s !== slot);
  const { cornerIdx, edgeIdx } = SLOT_PIECES[slot];

  // For depths 7-8, applying depth+1 or depth+2 random moves makes hitting exact depth much faster
  const walkSteps = targetDepth >= 7 ? targetDepth + 2 : targetDepth;

  for (let attempt = 0; attempt < 250; attempt++) {
    let e0 = 8, e1 = 10, e2 = 12, e3 = 14;
    let sc = cornerIdx * 3, se = edgeIdx * 2;

    const scrambleMoves: string[] = [];
    let prevFace = -1;
    let prevPrevFace = -1;

    for (let step = 0; step < walkSteps; step++) {
      const validMoves: number[] = [];
      for (let m = 0; m < 18; m++) {
        const f = MOVE_FACE_IDX[m];
        if (step === 0 && f === 0) continue; // Don't start with a no-op U turn
        if (f === prevFace) continue;
        if (f === prevPrevFace && OPP_FACE_IDX[f] === prevFace) continue;
        validMoves.push(m);
      }
      const m = pick(validMoves);
      const em = EDGE_MOVE[m];
      e0 = em[e0]; e1 = em[e1]; e2 = em[e2]; e3 = em[e3];
      sc = CORNER_MOVE[m][sc]; se = em[se];
      scrambleMoves.push(ALL_18_MOVES[m]);
      prevPrevFace = prevFace;
      prevFace = MOVE_FACE_IDX[m];
    }

    // Mathematically verify exact optimal depth === targetDepth & collect up to 4 optimal solutions
    const solved = solveXCrossExact({ e0, e1, e2, e3, sc, se }, slot, targetDepth, 4);
    if (solved.optimalDepth !== targetDepth) continue;

    // Randomize the other 3 F2L slots + Last Layer without touching Cross + target slot
    const bgMoves: string[] = [];
    for (let i = 0; i < 14; i++) {
      bgMoves.push(pick(['U', "U'", 'U2']));
      bgMoves.push(pick(SLOT_TRIGGERS[pick(otherSlots)]));
    }
    bgMoves.push(pick(['U', "U'", 'U2']));

    return {
      slot,
      depth: targetDepth,
      setupFromSolved: `${bgMoves.join(' ')} ${scrambleMoves.join(' ')}`,
      optimalSolutions: solved.solutions,
    };
  }

  // Guaranteed fallback if random walk misses on depth 8
  const fallback = "F R U' R' D2 F' L B".split(' ').slice(0, targetDepth).join(' ');
  return {
    slot,
    depth: targetDepth,
    setupFromSolved: fallback,
    optimalSolutions: [invertAlg(fallback)],
  };
}

function solveCrossExact(
  e0Init: number,
  e1Init: number,
  e2Init: number,
  e3Init: number,
  maxSolutions: number
): { optimalDepth: number; solutions: string[] } {
  const opt = CROSS_DIST[((e0Init * 24 + e1Init) * 24 + e2Init) * 24 + e3Init];
  if (opt === 255) return { optimalDepth: -1, solutions: [] };

  const path: number[] = [];
  const solutions: string[] = [];

  function dfs(e0: number, e1: number, e2: number, e3: number, rem: number, lastFace: number, prevFace: number): void {
    if (solutions.length >= maxSolutions) return;
    if (CROSS_DIST[((e0 * 24 + e1) * 24 + e2) * 24 + e3] > rem) return;
    if (rem === 0) {
      if (e0 === 8 && e1 === 10 && e2 === 12 && e3 === 14) {
        solutions.push(path.map((m) => ALL_18_MOVES[m]).join(' '));
      }
      return;
    }
    for (let m = 0; m < 18; m++) {
      const f = MOVE_FACE_IDX[m];
      if (f === lastFace) continue;
      if (f === prevFace && OPP_FACE_IDX[f] === lastFace) continue;
      if (OPP_FACE_IDX[f] === lastFace && f < lastFace) continue;
      const em = EDGE_MOVE[m];
      path.push(m);
      dfs(em[e0], em[e1], em[e2], em[e3], rem - 1, f, lastFace);
      path.pop();
      if (solutions.length >= maxSolutions) return;
    }
  }

  dfs(e0Init, e1Init, e2Init, e3Init, opt, -1, -1);
  return { optimalDepth: opt, solutions };
}

function generateExactCross(depth: number) {
  buildXCrossTables();
  const targetDepth = Math.max(1, Math.min(8, Math.round(depth)));
  const walkSteps = targetDepth >= 7 ? targetDepth + 3 : targetDepth + 1;

  for (let attempt = 0; attempt < 400; attempt++) {
    let e0 = 8, e1 = 10, e2 = 12, e3 = 14;
    const scrambleMoves: string[] = [];
    let prevFace = -1;
    let prevPrevFace = -1;

    for (let step = 0; step < walkSteps; step++) {
      const validMoves: number[] = [];
      for (let m = 0; m < 18; m++) {
        const f = MOVE_FACE_IDX[m];
        if (step === 0 && f === 0) continue;
        if (f === prevFace) continue;
        if (f === prevPrevFace && OPP_FACE_IDX[f] === prevFace) continue;
        validMoves.push(m);
      }
      const m = pick(validMoves);
      const em = EDGE_MOVE[m];
      e0 = em[e0]; e1 = em[e1]; e2 = em[e2]; e3 = em[e3];
      scrambleMoves.push(ALL_18_MOVES[m]);
      prevPrevFace = prevFace;
      prevFace = MOVE_FACE_IDX[m];
    }

    const opt = CROSS_DIST[((e0 * 24 + e1) * 24 + e2) * 24 + e3];
    if (opt !== targetDepth) continue;

    const solved = solveCrossExact(e0, e1, e2, e3, 4);
    const bgMoves: string[] = [];
    for (let i = 0; i < 14; i++) {
      bgMoves.push(pick(['U', "U'", 'U2']));
      bgMoves.push(pick(SLOT_TRIGGERS[pick(SLOTS)]));
    }
    bgMoves.push(pick(['U', "U'", 'U2']));

    return {
      depth: targetDepth,
      setupFromSolved: `${bgMoves.join(' ')} ${scrambleMoves.join(' ')}`,
      optimalSolutions: solved.solutions,
    };
  }

  const fallback = "F R' D2 L B' U2 F' R".split(' ').slice(0, targetDepth).join(' ');
  return {
    depth: targetDepth,
    setupFromSolved: fallback,
    optimalSolutions: [invertAlg(fallback)],
  };
}

function initAll() {
  buildXCrossTables();
  if (!kociembaReady) {
    Cube.initSolver();
    kociembaReady = true;
  }
  self.postMessage({ type: 'READY' });
}

self.onmessage = (e: MessageEvent) => {
  const msg = e.data;
  if (msg.type === 'INIT') {
    initAll();
    return;
  }

  if (msg.type === 'GEN_FULL') {
    try {
      initAll();
      const rndCube = (Cube as unknown as { random: () => { asString: () => string } }).random();
      self.postMessage({ type: 'FULL_RESULT', id: msg.id, targetFacelets: rndCube.asString() });
    } catch (err) {
      self.postMessage({ type: 'FULL_ERROR', id: msg.id, error: String(err) });
    }
    return;
  }

  if (msg.type === 'GEN_CROSS') {
    try {
      const result = generateExactCross(msg.depth);
      self.postMessage({ type: 'CROSS_RESULT', id: msg.id, ...result });
    } catch (err) {
      self.postMessage({ type: 'CROSS_ERROR', id: msg.id, error: String(err) });
    }
    return;
  }

  if (msg.type === 'GEN_XCROSS') {
    try {
      const result = generateExactXCross(msg.depth, msg.slot);
      self.postMessage({ type: 'XCROSS_RESULT', id: msg.id, ...result });
    } catch (err) {
      self.postMessage({ type: 'XCROSS_ERROR', id: msg.id, error: String(err) });
    }
    return;
  }

  if (msg.type === 'CHAIN') {
    try {
      initAll();
      const { id, currentFacelets, targetFacelets } = msg;
      if (currentFacelets === targetFacelets) {
        self.postMessage({ type: 'CHAIN_RESULT', id, alg: '' });
        return;
      }

      const curSolve = Cube.fromString(currentFacelets).solve();
      const targetSolve = Cube.fromString(targetFacelets).solve();

      const delta = new Cube();
      delta.move(targetSolve);
      delta.move(invertAlg(curSolve));

      const transition = delta.solve().trim();
      self.postMessage({ type: 'CHAIN_RESULT', id, alg: transition });
    } catch (err) {
      self.postMessage({ type: 'CHAIN_ERROR', id: msg.id, error: String(err) });
    }
  }
};
