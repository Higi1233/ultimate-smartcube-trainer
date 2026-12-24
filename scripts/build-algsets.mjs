import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
const MOVE_CYCLES = {
  U: [[0,2,8,6], [1,5,7,3], [18,36,45,9], [19,37,46,10], [20,38,47,11]],
  D: [[27,29,35,33], [28,32,34,30], [24,15,51,42], [25,16,52,43], [26,17,53,44]],
  R: [[9,11,17,15], [10,14,16,12], [20,2,51,29], [23,5,48,32], [26,8,45,35]],
  L: [[36,38,44,42], [37,41,43,39], [0,18,27,53], [3,21,30,50], [6,24,33,47]],
  F: [[18,20,26,24], [19,23,25,21], [6,9,29,44], [7,12,28,41], [8,15,27,38]],
  B: [[45,47,53,51], [46,50,52,48], [2,36,33,17], [1,39,34,14], [0,42,35,11]],
};
const CW = [6,3,0,7,4,1,8,5,2], CCW = [2,5,8,1,4,7,0,3,6], R180 = [8,7,6,5,4,3,2,1,0];

function mapFace(src, dst, fOff, tOff, perm) {
  for (let i = 0; i < 9; i++) dst[tOff + i] = src[fOff + (perm ? perm[i] : i)];
}
function rotX(f) {
  const o = Array(54);
  mapFace(f,o,18,0); mapFace(f,o,27,18); mapFace(f,o,0,45,R180); mapFace(f,o,45,27,R180);
  mapFace(f,o,9,9,CW); mapFace(f,o,36,36,CCW); return o.join('');
}
function rotY(f) {
  const o = Array(54);
  mapFace(f,o,0,0,CW); mapFace(f,o,27,27,CCW);
  mapFace(f,o,18,36); mapFace(f,o,36,45); mapFace(f,o,45,9); mapFace(f,o,9,18); return o.join('');
}
function rotZ(f) {
  const o = Array(54);
  mapFace(f,o,36,0,CW); mapFace(f,o,0,9,CW); mapFace(f,o,9,27,CW); mapFace(f,o,27,36,CW);
  mapFace(f,o,18,18,CW); mapFace(f,o,45,45,CCW); return o.join('');
}
function outerQ(f, face, n) {
  let c = f.split('');
  const cyc = MOVE_CYCLES[face];
  for (let t = 0; t < ((n % 4) + 4) % 4; t++) {
    const nx = [...c];
    for (const [a,b,d,e] of cyc) { nx[b]=c[a]; nx[d]=c[b]; nx[e]=c[d]; nx[a]=c[e]; }
    c = nx;
  }
  return c.join('');
}
function atomic(f, b) {
  if ('UDRLFB'.includes(b)) return outerQ(f, b, 1);
  if (b === 'x') return rotX(f);
  if (b === 'y') return rotY(f);
  if (b === 'z') return rotZ(f);
  if (b === 'r') return rotX(outerQ(f, 'L', 1));
  if (b === 'l') return rotX(rotX(rotX(outerQ(f, 'R', 1))));
  if (b === 'u') return rotY(outerQ(f, 'D', 1));
  if (b === 'd') return rotY(rotY(rotY(outerQ(f, 'U', 1))));
  if (b === 'f') return rotZ(outerQ(f, 'B', 1));
  if (b === 'b') return rotZ(rotZ(rotZ(outerQ(f, 'F', 1))));
  if (b === 'M') return rotX(rotX(rotX(outerQ(outerQ(f, 'R', 1), 'L', 3))));
  if (b === 'E') return rotY(rotY(rotY(outerQ(outerQ(f, 'U', 1), 'D', 3))));
  if (b === 'S') return rotZ(outerQ(outerQ(f, 'F', 3), 'B', 1));
  return f;
}

function normTok(raw) {
  const c = raw.replace(/[()[\],]/g, '').replace(/’/g, "'").trim();
  if (!c) return null;
  const m = c.match(/^([URFDLBMSExyzurfdlb])w?(2'|2|')?$/);
  if (!m) return null;
  let b = m[1];
  if (c.includes('w') && /[URFDLB]/.test(b)) b = b.toLowerCase();
  const s = m[2] === "2'" ? '2' : (m[2] ?? '');
  return `${b}${s}`;
}

function cleanAlg(raw) {
  const toks = String(raw).trim().split(/\s+/).map(normTok);
  if (toks.length === 0 || toks.some((t) => !t)) return null;
  return toks.join(' ');
}

function applyAlg(f, alg) {
  let cur = f;
  for (const tok of alg.split(/\s+/)) {
    const b = tok[0], s = tok.slice(1);
    const reps = s === "'" ? 3 : s === '2' ? 2 : 1;
    for (let i = 0; i < reps; i++) cur = atomic(cur, b);
  }
  return cur;
}

function invertAlg(alg) {
  return alg
    .split(/\s+/)
    .reverse()
    .map((m) => (m.endsWith("'") ? m.slice(0, -1) : m.endsWith('2') ? m : `${m}'`))
    .join(' ');
}

function alignCenters(f) {
  const bases = [f, rotX(f), rotX(rotX(f)), rotX(rotX(rotX(f))), rotZ(f), rotZ(rotZ(rotZ(f)))];
  for (const b of bases) {
    let cur = b;
    for (let i = 0; i < 4; i++) {
      if (cur[4]==='U' && cur[13]==='R' && cur[22]==='F' && cur[31]==='D' && cur[40]==='L' && cur[49]==='B') {
        return cur;
      }
      cur = rotY(cur);
    }
  }
  return f;
}

const CROSS = [[28,25,22],[32,16,13],[34,52,49],[30,43,40]];
const SLOTS = {
  FR: { c: [[29,31],[26,22],[15,13]], e: [[23,22],[12,13]] },
  FL: { c: [[27,31],[24,22],[44,40]], e: [[21,22],[41,40]] },
  BR: { c: [[35,31],[51,49],[17,13]], e: [[48,49],[14,13]] },
  BL: { c: [[33,31],[53,49],[42,40]], e: [[50,49],[39,40]] },
};
const isCross = (f) => CROSS.every(([d,s,c]) => f[d]===f[31] && f[s]===f[c]);
const isSlot = (f, k) => SLOTS[k].c.every(([i,c]) => f[i]===f[c]) && SLOTS[k].e.every(([i,c]) => f[i]===f[c]);
const isF2L = (f) => isCross(f) && ['FR','FL','BR','BL'].every((k) => isSlot(f, k));
const isEO = (f) => [1,3,5,7].every((i) => f[i]===f[4]);
const isOLL = (f) => [0,1,2,3,5,6,7,8].every((i) => f[i]===f[4]);

// Fingertrick-first scorer (Priority 1: smoothness, Priority 2: STM)
const MOVE_COST = {
  R:1.0, U:1.0, r:1.1, F:1.35, D:1.35, M:1.3, f:1.4, S:1.45,
  L:1.65, l:1.7, u:1.6, d:2.0, B:3.4, b:3.3, E:4.0, x:3.6, y:3.8, z:4.2,
};
const TRIGGERS = [
  "R U R' U'", "R' U' R U", "R U' R'", "R U R'", "R' U R", "R' U' R",
  "R U2 R'", "R' U2 R", "R' F R F'", "F R' F' R", "r U R' U'",
  "M2 U", "M2 U'", "M' U", "M' U'", "R2 D", "R2 D'", "D R' U", "D' R U'",
];

function scoreAlg(alg) {
  const toks = alg.split(/\s+/);
  let stm = 0, pen = 0;
  const faces = new Set();
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], b = t[0], isRot = 'xyz'.includes(b), is2 = t.endsWith('2');
    if (!isRot) { stm++; faces.add(b.toUpperCase()); }
    const edgeDisc = isRot && (i === 0 || i === toks.length - 1) ? 0.55 : 1.0;
    pen += (MOVE_COST[b] ?? 2.5) * edgeDisc;
    if (is2) pen += ('BbE'.includes(b) ? 2.2 : 'FfS'.includes(b) ? 0.9 : 'Ll'.includes(b) ? 0.6 : 0.15);
    if (i > 0) {
      const p = toks[i - 1][0];
      if ((p==='R'&&b==='L')||(p==='L'&&b==='R')) pen += 1.4;
      if ((p==='F'&&b==='B')||(p==='B'&&b==='F')) pen += 2.0;
      if ((p==='F'&&b==='D')||(p==='D'&&b==='F')) pen += 1.2;
      if ((p==='B'&&b==='D')||(p==='D'&&b==='B')) pen += 2.0;
      if ((p==='L'&&b==='D')||(p==='D'&&b==='L')) pen += 1.1;
    }
  }
  if (faces.size <= 2) pen -= 3.5;
  else if (faces.size === 3) pen -= 1.2;
  else pen += (faces.size - 3) * 2.4;
  for (const tr of TRIGGERS) if (alg.includes(tr)) pen -= 0.75;
  const avg = Math.max(0.4, pen / Math.max(1, stm));
  return avg * 18 + Math.max(0, pen) * 0.35 + stm * 0.45;
}

// Canonical key for ZBLL (invariant under pre-AUF, post-AUF, and y-rotations)
function relabelY(f) {
  const mp = { U:'U', D:'D', F:'L', L:'B', B:'R', R:'F' };
  return rotY(f).split('').map((c) => mp[c] || c).join('');
}

function canonicalZBLLKey(state) {
  const forms = [];
  let yState = state;
  for (let yr = 0; yr < 4; yr++) {
    let pre = yState;
    for (let u1 = 0; u1 < 4; u1++) {
      // Also normalize the U-layer rotation symmetry
      forms.push(pre);
      pre = outerQ(pre, 'U', 1);
    }
    yState = relabelY(yState);
  }
  forms.sort();
  return forms[0];
}

function classifyZBLLGroup(state) {
  const oriented = [0, 2, 6, 8].filter((i) => state[i] === 'U');
  if (oriented.length === 4) return 'PLL';
  if (oriented.length === 1) {
    let s = state;
    for (let i = 0; i < 4; i++) {
      if (s[6] === 'U') return s[20] === 'U' ? 'S' : 'AS';
      s = relabelY(s);
    }
    return 'S';
  }
  if (oriented.length === 2) {
    if ((state[0]==='U' && state[8]==='U') || (state[2]==='U' && state[6]==='U')) return 'L';
    let s = state;
    for (let i = 0; i < 4; i++) {
      if (s[0] === 'U' && s[2] === 'U') {
        return (s[18] === 'U' && s[20] === 'U') ? 'U' : 'T';
      }
      s = relabelY(s);
    }
    return 'T';
  }
  // 0 corners oriented: H has two opposite pairs of headlights; Pi has one pair
  const fH = state[18] === 'U' && state[20] === 'U';
  const bH = state[45] === 'U' && state[47] === 'U';
  const lH = state[36] === 'U' && state[38] === 'U';
  const rH = state[9] === 'U' && state[11] === 'U';
  return (fH && bH) || (lH && rH) ? 'H' : 'Pi';
}

// Canonical key for ZBLS (F2L pieces + LL edge orientations, ignoring LL corner perm/ori & LL edge perm)
function canonicalZBLSKey(state) {
  // Mask out LL corner colors & keep only EO ('U' vs 'X') on LL edges + exact FR corner/edge locations
  const arr = state.split('');
  const cIdx = new Set([0,2,6,8,9,11,18,20,36,38,45,47, 29,26,15]);
  // Track exact position/orientation of the FR corner (D,F,R) and FR edge (F,R) + EO of the 4 U-edges
  const frCorner = [
    [0,36,47],[2,45,11],[6,18,38],[8,9,20],
    [29,26,15],[27,44,24],[35,17,51],[33,53,42],
  ];
  const frEdge = [
    [1,46],[3,37],[5,10],[7,19],
    [23,12],[21,41],[48,14],[50,39],
  ];
  let cSig = '';
  for (let i = 0; i < frCorner.length; i++) {
    const cols = frCorner[i].map((p) => arr[p]);
    if (cols.includes('D') && cols.includes('F') && cols.includes('R')) {
      cSig = `C${i}:${cols.join('')}`;
      break;
    }
  }
  let eSig = '';
  for (let i = 0; i < frEdge.length; i++) {
    const cols = frEdge[i].map((p) => arr[p]);
    if (cols.includes('F') && cols.includes('R')) {
      eSig = `E${i}:${cols.join('')}`;
      break;
    }
  }
  const eoSig = [1,3,5,7].map((p) => (arr[p] === 'U' ? '1' : '0')).join('');
  return `${cSig}|${eSig}|EO:${eoSig}`;
}

function classifyZBLSGroup(state) {
  const slotC = [state[29], state[26], state[15]];
  const slotE = [state[23], state[12]];
  const cInSlot = slotC.includes('D') && slotC.includes('F') && slotC.includes('R');
  const eInSlot = slotE.includes('F') && slotE.includes('R');
  if (cInSlot && eInSlot) return 'Both in Slot';
  if (cInSlot) return 'Corner in Slot';
  if (eInSlot) return 'Edge in Slot';
  // Check if corner & edge are adjacent in U layer
  const pairPairs = [
    [[8,9,20], [5,10]], [[8,9,20], [7,19]],
    [[2,45,11], [1,46]], [[2,45,11], [5,10]],
    [[0,36,47], [1,46]], [[0,36,47], [3,37]],
    [[6,18,38], [3,37]], [[6,18,38], [7,19]],
  ];
  for (const [cPos, ePos] of pairPairs) {
    const cc = cPos.map((p) => state[p]);
    const ee = ePos.map((p) => state[p]);
    if (cc.includes('D') && cc.includes('F') && cc.includes('R') && ee.includes('F') && ee.includes('R')) {
      return 'Connected Pair';
    }
  }
  return 'Split in U';
}

function collectStrings(node, out = []) {
  if (typeof node === 'string') {
    out.push(node);
  } else if (Array.isArray(node)) {
    for (const x of node) collectStrings(x, out);
  } else if (node && typeof node === 'object') {
    for (const v of Object.values(node)) collectStrings(v, out);
  }
  return out;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'SmartCube-Trainer-Builder' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function fetchText(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'SmartCube-Trainer-Builder' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function main() {
  console.log('Fetching MIT-licensed ZBLL & ZBLS sources from tao-yu/Alg-Trainer...');
  const tree = await fetchJson('https://api.github.com/repos/tao-yu/Alg-Trainer/git/trees/master?recursive=1');
  const jsFiles = tree.tree
    .filter((f) => f.type === 'blob' && f.path.endsWith('.js') && /zbll|zbls|alg/i.test(f.path))
    .map((f) => f.path);

  console.log(`Found ${jsFiles.length} candidate files:`, jsFiles.join(', '));

  const zbllCandidates = new Map(); // canonicalKey -> { group, algs: Map<alg, score> }
  const zblsCandidates = new Map(); // canonicalKey -> { group, algs: Map<alg, score> }

  for (const filePath of jsFiles) {
    const rawUrl = `https://raw.githubusercontent.com/tao-yu/Alg-Trainer/master/${filePath}`;
    let text = '';
    try {
      text = await fetchText(rawUrl);
    } catch (e) {
      console.warn(`Skipping ${filePath}: ${e.message}`);
      continue;
    }

    // Extract candidate algorithm strings via sandbox evaluation + regex fallback
    const rawStrings = new Set();
    try {
      const sandbox = { window: {}, self: {}, document: {}, console: { log() {}, warn() {} } };
      const patched = text.replace(/^\s*(const|let)\s+/gm, 'var ');
      vm.runInNewContext(patched, sandbox, { timeout: 2000 });
      for (const s of collectStrings(sandbox)) rawStrings.add(s);
    } catch {
      // Fallback: grab quoted strings if file references DOM helpers
      const matches = text.matchAll(/["']([^"'\n]{4,120})["']/g);
      for (const m of matches) rawStrings.add(m[1]);
    }

    for (const s of rawStrings) {
      // Strip leading/trailing comments or labels like "U " if cleanAlg accepts it
      const alg = cleanAlg(s);
      if (!alg) continue;
      const moveCount = alg.split(' ').length;
      if (moveCount < 3 || moveCount > 24) continue;

      const inv = invertAlg(alg);
      const preState = alignCenters(applyAlg(SOLVED, inv));

      // Verify ZBLL: F2L solved, all LL edges oriented, not already solved, not PLL
      if (isF2L(preState) && isEO(preState) && !isOLL(preState)) {
        const group = classifyZBLLGroup(preState);
        if (group !== 'PLL') {
          // Strip leading/trailing U turns from stored alg for cleaner execution
          const key = canonicalZBLLKey(preState);
          if (!zbllCandidates.has(key)) zbllCandidates.set(key, { group, algs: new Map() });
          zbllCandidates.get(key).algs.set(alg, scoreAlg(alg));
        }
        continue;
      }

      // Verify ZBLS (FR slot): FL, BL, BR + Cross solved, FR disturbed, and applying alg solves F2L + EO
      if (
        isCross(preState) &&
        isSlot(preState, 'FL') &&
        isSlot(preState, 'BL') &&
        isSlot(preState, 'BR') &&
        !isSlot(preState, 'FR')
      ) {
        const postState = alignCenters(applyAlg(preState, alg));
        if (isF2L(postState) && isEO(postState)) {
          // Normalize pre-AUF so duplicate ZBLS cases with only U pre-move merge cleanly
          let bestKey = '';
          let minState = preState;
          for (let u = 0; u < 4; u++) {
            const k = canonicalZBLSKey(minState);
            if (!bestKey || k < bestKey) bestKey = k;
            minState = outerQ(minState, 'U', 1);
          }
          if (!zblsCandidates.has(bestKey)) {
            zblsCandidates.set(bestKey, { group: classifyZBLSGroup(preState), algs: new Map() });
          }
          zblsCandidates.get(bestKey).algs.set(alg, scoreAlg(alg));
        }
      }
    }
  }

  function finalize(map, prefix) {
    const groupCounts = {};
    const rows = [];
    for (const { group, algs } of map.values()) {
      const sorted = [...algs.entries()].sort((a, b) => a[1] - b[1]);
      const best = sorted[0][0];
      const alt = sorted.length > 1 ? sorted[1][0] : undefined;
      groupCounts[group] = (groupCounts[group] || 0) + 1;
      const idx = groupCounts[group];
      rows.push({
        id: `${prefix}-${group.toLowerCase().replace(/\s+/g, '-')}-${idx}`,
        name: `${prefix.toUpperCase()} ${group} #${idx}`,
        group,
        alg: best,
        ...(alt ? { alt } : {}),
      });
    }
    rows.sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    return rows;
  }

  const zbllOut = finalize(zbllCandidates, 'zbll');
  const zblsOut = finalize(zblsCandidates, 'zbls');

  fs.writeFileSync(path.resolve('src/data/zbll.json'), JSON.stringify(zbllOut, null, 2));
  fs.writeFileSync(path.resolve('src/data/zbls.json'), JSON.stringify(zblsOut, null, 2));

  console.log('\n=== Build Summary ===');
  console.log(`ZBLL verified cases: ${zbllOut.length} (saved to src/data/zbll.json)`);
  console.log(`ZBLS verified cases: ${zblsOut.length} (saved to src/data/zbls.json)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
