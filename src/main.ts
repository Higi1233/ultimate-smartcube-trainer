import './style.css';
import type { GanCubeConnection, GanCubeEvent } from 'gan-web-bluetooth';
import { connectGanI4 } from './cube/ganConnection';
import { checkGoal, type TrainerMode } from './cube/goalDetectors';
import {
  advanceScrambleQueue,
  applyMove,
  getOrientedFacelets,
  ORIENTATION_SPECS,
  type OrientationMode,
  type QueueMove,
  remapMoveForOrientation,
  SOLVED_FACELETS,
  targetHardwareFromUserAlg,
} from './cube/cubeEngine';
import { CASE_BANK, getGroupsForMode } from './cube/cases';
import { generateXCross, type TargetSlotOption } from './cube/xcrossGen';
import { SmartCube3D } from './cube/cube3d';

type Phase = 'SCRAMBLE' | 'READY' | 'SOLVING' | 'SOLVED';

let conn: GanCubeConnection | null = null;
let mode: TrainerMode = 'xcross';
let orientation: OrientationMode = 'white-bottom';
let colorNeutral = false;
let strictAUF = false;
let autoChain = true;

let xcrossDepth = 5;
let targetSlot: TargetSlotOption = 'FR';

// Per-mode active subgroup filters (empty set = all groups active)
const selectedSubsets: Record<Exclude<TrainerMode, 'xcross'>, Set<string>> = {
  zbls: new Set(),
  oll: new Set(),
  pll: new Set(),
  zbll: new Set(),
};

let hardwareFacelets = SOLVED_FACELETS;
let targetHardwareFacelets = SOLVED_FACELETS;
let currentSetupFromSolved = '';
let currentCaseName = '';
let currentHint = '';
let currentHintMeta = '';
let currentAlt = '';
let scrambleQueue: QueueMove[] = [];
let phase: Phase = 'SCRAMBLE';

let readyAt = 0;
let firstMoveAt = 0;
let rafId = 0;
let autoNextTimer: number | null = null;
let solveMoves: string[] = [];

let needsInitialChain = false;
let resetIgnoreUntil = 0;

const solverWorker = new Worker(new URL('./cube/solverWorker.ts', import.meta.url), {
  type: 'module',
});
let solverReady = false;
let chainReqId = 0;
let latestChainToken = 0;
const pendingChains = new Map<number, (alg: string) => void>();

// DOM refs
const btDot = document.getElementById('bt-dot')!;
const btStatus = document.getElementById('bt-status')!;
const batteryBadge = document.getElementById('battery-badge')!;
const solverBadge = document.getElementById('solver-badge')!;
const macInput = document.getElementById('mac-input') as HTMLInputElement;
const connectBtn = document.getElementById('connect-btn') as HTMLButtonElement;
const resetSolvedBtn = document.getElementById('reset-solved-btn') as HTMLButtonElement;
const recenterGyroBtn = document.getElementById('recenter-gyro-btn') as HTMLButtonElement;

const orientationSelect = document.getElementById('orientation-select') as HTMLSelectElement;
const gyroToggle = document.getElementById('gyro-toggle') as HTMLInputElement;
const autoNextToggle = document.getElementById('autonext-toggle') as HTMLInputElement;
const cnToggle = document.getElementById('cn-toggle') as HTMLInputElement;
const aufToggle = document.getElementById('auf-toggle') as HTMLInputElement;
const xcrossBar = document.getElementById('xcross-bar')!;
const subsetBar = document.getElementById('subset-bar')!;
const subsetLabel = document.getElementById('subset-label')!;
const subsetPills = document.getElementById('subset-pills')!;
const activeCountBadge = document.getElementById('active-count-badge')!;

const caseGroupEl = document.getElementById('case-group')!;
const caseNameEl = document.getElementById('case-name')!;
const refBanner = document.getElementById('ref-banner')!;
const scrambleBar = document.getElementById('scramble-bar')!;
const hintBar = document.getElementById('hint-bar')!;
const phasePill = document.getElementById('phase-pill')!;
const timerDisplay = document.getElementById('timer-display')!;
const mRecog = document.getElementById('m-recog')!;
const mExec = document.getElementById('m-exec')!;
const mMoves = document.getElementById('m-moves')!;
const mTps = document.getElementById('m-tps')!;
const liveAlgEl = document.getElementById('live-alg')!;
const historyList = document.getElementById('history-list')!;

const cube3d = new SmartCube3D(document.getElementById('cube-mount')!);

function getCurrentDisplayFacelets(): string {
  return getOrientedFacelets(hardwareFacelets, orientation, false)[0];
}

function getFilteredPool(m: Exclude<TrainerMode, 'xcross'>) {
  const all = CASE_BANK[m];
  const active = selectedSubsets[m];
  if (active.size === 0) return all;
  const filtered = all.filter((c) => active.has(c.group));
  return filtered.length > 0 ? filtered : all;
}

function renderSubsetBar() {
  if (mode === 'xcross') {
    xcrossBar.classList.remove('hidden');
    subsetBar.classList.add('hidden');
    return;
  }
  xcrossBar.classList.add('hidden');
  subsetBar.classList.remove('hidden');

  const groups = getGroupsForMode(mode);
  const active = selectedSubsets[mode];
  const pool = getFilteredPool(mode);
  subsetLabel.textContent = `${mode.toUpperCase()} Subsets:`;
  activeCountBadge.textContent = `${pool.length} / ${CASE_BANK[mode].length} cases`;

  subsetPills.innerHTML = groups
    .map(({ group, count }) => {
      const isActive = active.size === 0 || active.has(group);
      return `<button data-group="${group}" class="${isActive ? 'active' : ''}">${group} (${count})</button>`;
    })
    .join('');
}

function renderReferenceBannerAndSlots() {
  const spec = ORIENTATION_SPECS[orientation];
  refBanner.innerHTML = `
    <span style="color: var(--muted); text-transform: uppercase; font-size: 0.72rem; letter-spacing: 0.08em;">Scramble Hold Reference:</span>
    <span class="ref-chip"><span class="swatch" style="background:${spec.frontHex}"></span>${spec.frontColor} Front (F)</span>
    <span class="ref-chip"><span class="swatch" style="background:${spec.topHex}"></span>${spec.topColor} Top (U)</span>
    <span class="ref-chip"><span class="swatch" style="background:${spec.bottomHex}"></span>${spec.bottomColor} Bottom (D)</span>
  `;

  const slotNames: Record<'BL' | 'BR' | 'FL' | 'FR', string> = {
    BL: 'Back Left',
    BR: 'Back Right',
    FL: 'Front Left',
    FR: 'Front Right',
  };
  (['BL', 'BR', 'FL', 'FR'] as const).forEach((slot) => {
    const btn = document.querySelector<HTMLButtonElement>(`#slot-pills button[data-slot="${slot}"]`);
    if (btn) btn.textContent = `${slotNames[slot]} (${spec.slotPairs[slot]})`;
  });
}

function remapAlgForOrientation(alg: string, orient: OrientationMode): string {
  return alg
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((m) => remapMoveForOrientation(m, orient))
    .join(' ');
}

function requestChainedAlg(fromHw: string, toHw: string): Promise<string> {
  return new Promise((resolve) => {
    const id = ++chainReqId;
    pendingChains.set(id, resolve);
    solverWorker.postMessage({
      type: 'CHAIN',
      id,
      currentFacelets: fromHw,
      targetFacelets: toHw,
    });
  });
}

solverWorker.onmessage = (e: MessageEvent) => {
  const msg = e.data;
  if (msg.type === 'READY') {
    solverReady = true;
    solverBadge.textContent = 'Chain Solver: Ready';
    solverBadge.classList.add('ready');
    if (phase === 'SCRAMBLE' && (needsInitialChain || scrambleQueue.length === 0)) {
      needsInitialChain = false;
      void rechainCurrentTarget();
    }
  } else if (msg.type === 'CHAIN_RESULT') {
    const cb = pendingChains.get(msg.id);
    if (cb) {
      pendingChains.delete(msg.id);
      cb(msg.alg);
    }
  } else if (msg.type === 'CHAIN_ERROR') {
    console.error('Chain solver error:', msg.error);
    const cb = pendingChains.get(msg.id);
    if (cb) {
      pendingChains.delete(msg.id);
      cb('');
    }
  }
};
solverWorker.postMessage({ type: 'INIT' });

function setPhase(next: Phase) {
  phase = next;
  phasePill.textContent = next;
  phasePill.className = 'phase-pill';
  if (next === 'READY') phasePill.classList.add('ready');
  if (next === 'SOLVING' || next === 'SOLVED') phasePill.classList.add('solving');
}

function renderScrambleBar() {
  if (phase === 'READY' || phase === 'SOLVING' || phase === 'SOLVED') {
    scrambleBar.innerHTML = `<span class="mv done">Scramble Ready — Solve ${mode.toUpperCase()}!</span>`;
    return;
  }
  if (scrambleQueue.length === 0) {
    scrambleBar.innerHTML = `<span class="mv">Computing transition scramble...</span>`;
    return;
  }
  scrambleBar.innerHTML = scrambleQueue
    .map((item, idx) => {
      const cls = item.isRecovery ? 'mv recovery' : idx === 0 ? 'mv next' : 'mv';
      return `<span class="${cls}">${item.move}</span>`;
    })
    .join('');
}

async function rechainCurrentTarget() {
  const token = ++latestChainToken;
  setPhase('SCRAMBLE');

  // Verify Green-front invariant on target state
  getOrientedFacelets(targetHardwareFacelets, orientation, false);

  const hasWideOrSlice = /[rludfbMSExyz]/.test(currentSetupFromSolved);
  let displayTransitionAlg = '';

  if (solverReady || hardwareFacelets !== SOLVED_FACELETS || hasWideOrSlice) {
    scrambleQueue = [];
    renderScrambleBar();
    const hwTransition = await requestChainedAlg(hardwareFacelets, targetHardwareFacelets);
    if (token !== latestChainToken) return;
    displayTransitionAlg = remapAlgForOrientation(hwTransition, orientation);
  } else {
    displayTransitionAlg = currentSetupFromSolved;
  }

  scrambleQueue = displayTransitionAlg
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((m) => ({ move: m }));

  if (scrambleQueue.length === 0 && hardwareFacelets === targetHardwareFacelets) {
    readyAt = performance.now();
    setPhase('READY');
    liveAlgEl.textContent = 'Target reached! Make your first turn to start timer.';
  } else {
    const spec = ORIENTATION_SPECS[orientation];
    liveAlgEl.textContent =
      hardwareFacelets === SOLVED_FACELETS
        ? `Hold ${spec.topColor} Top & Green Front, then follow the highlighted moves...`
        : `Chained from current state — hold ${spec.topColor} Top & Green Front!`;
  }
  renderScrambleBar();
}

async function prepareNextCase() {
  if (autoNextTimer) {
    clearTimeout(autoNextTimer);
    autoNextTimer = null;
  }
  cancelAnimationFrame(rafId);

  const spec = ORIENTATION_SPECS[orientation];
  let groupLabel = '';
  currentAlt = '';
  currentHintMeta = '';

  if (mode === 'xcross') {
    const gen = generateXCross(xcrossDepth, targetSlot);
    currentSetupFromSolved = gen.setupFromSolved;
    const slotTag =
      targetSlot === 'ANY'
        ? `Any/${gen.slot} (${spec.slotPairs[gen.slot]})`
        : `${gen.slot} (${spec.slotPairs[gen.slot]})`;
    currentCaseName = `XCross (${gen.depth}m · ${slotTag})`;
    currentHint = gen.referenceSolution;
    groupLabel = `XCROSS · ${gen.depth} MOVES · ${spec.bottomColor.toUpperCase()} CROSS`;
  } else {
    const pool = getFilteredPool(mode);
    const picked = pool[Math.floor(Math.random() * pool.length)];
    // Random pre-AUF for LL modes (skip for ZBLS so FR slot orientation stays exact)
    const preAuf = mode === 'zbls' ? '' : ['', 'U', "U'", 'U2'][Math.floor(Math.random() * 4)];
    currentSetupFromSolved = preAuf ? `${picked.setup} ${preAuf}` : picked.setup;
    currentCaseName = picked.name;
    currentHint = picked.hint;
    currentAlt = picked.alt || '';
    currentHintMeta = `Smoothness ${picked.smoothness}/100 · ${picked.stm} STM`;
    groupLabel = `${mode.toUpperCase()} · ${picked.group}`;
  }

  // Exact target facelets supporting wide/slice/rotation setups & Green Front
  targetHardwareFacelets = targetHardwareFromUserAlg(currentSetupFromSolved, orientation);

  caseGroupEl.textContent = groupLabel;
  caseNameEl.textContent = currentCaseName;
  hintBar.innerHTML = `
    <div><strong>Best Alg:</strong> ${currentHint}${currentHintMeta ? `<span class="ergo-badge">${currentHintMeta}</span>` : ''}</div>
    ${currentAlt ? `<div class="alt-line"><strong>Alt:</strong> ${currentAlt}</div>` : ''}
  `;
  hintBar.classList.add('hidden');

  renderSubsetBar();
  renderReferenceBannerAndSlots();
  cube3d.setDisplayMode(mode, targetSlot);
  cube3d.setFacelets(getCurrentDisplayFacelets());

  solveMoves = [];
  timerDisplay.textContent = '0.00';
  mRecog.textContent = '—';
  mExec.textContent = '—';
  mMoves.textContent = '0';
  mTps.textContent = '—';

  await rechainCurrentTarget();
}

function tickTimer() {
  if (phase !== 'SOLVING') return;
  const elapsed = (performance.now() - firstMoveAt) / 1000;
  timerDisplay.textContent = elapsed.toFixed(2);
  rafId = requestAnimationFrame(tickTimer);
}

function logSolve(recogSec: number, execSec: number, moves: string[]) {
  const empty = historyList.querySelector('.empty');
  if (empty) empty.remove();

  const total = recogSec + execSec;
  const tps = execSec > 0 ? (moves.length / execSec).toFixed(2) : '—';
  const item = document.createElement('div');
  item.className = 'history-item';
  item.innerHTML = `
    <div class="history-top">
      <span>${currentCaseName}</span>
      <span>${total.toFixed(2)}s</span>
    </div>
    <div class="history-sub">Recog ${recogSec.toFixed(2)}s · Exec ${execSec.toFixed(2)}s · ${moves.length}m (${tps} TPS)</div>
    <div class="history-sub">You: ${moves.join(' ')}</div>
    <div class="history-sub">Best: ${currentHint}</div>
  `;
  historyList.prepend(item);
}

function handleMove(displayMove: string, hardwareMove: string) {
  hardwareFacelets = applyMove(hardwareFacelets, hardwareMove);
  cube3d.animateMove(displayMove, getCurrentDisplayFacelets());

  if (phase === 'SCRAMBLE') {
    scrambleQueue = advanceScrambleQueue(scrambleQueue, displayMove);
    if (scrambleQueue.length === 0 || hardwareFacelets === targetHardwareFacelets) {
      scrambleQueue = [];
      readyAt = performance.now();
      setPhase('READY');
      liveAlgEl.textContent = 'Target reached! Make your first turn to start timer.';
    }
    renderScrambleBar();
    return;
  }

  if (phase === 'READY') {
    firstMoveAt = performance.now();
    const recogSec = (firstMoveAt - readyAt) / 1000;
    mRecog.textContent = `${recogSec.toFixed(2)}s`;
    setPhase('SOLVING');
    tickTimer();
  }

  if (phase === 'SOLVING') {
    solveMoves.push(displayMove);
    mMoves.textContent = String(solveMoves.length);
    liveAlgEl.textContent = solveMoves.join(' ');

    const candidates = getOrientedFacelets(hardwareFacelets, orientation, colorNeutral);
    const solved = candidates.some((f) => checkGoal(f, mode, { targetSlot, strictAUF }));

    if (solved) {
      cancelAnimationFrame(rafId);
      const now = performance.now();
      const recogSec = (firstMoveAt - readyAt) / 1000;
      const execSec = (now - firstMoveAt) / 1000;
      const tps = execSec > 0 ? solveMoves.length / execSec : 0;

      timerDisplay.textContent = (recogSec + execSec).toFixed(2);
      mExec.textContent = `${execSec.toFixed(2)}s`;
      mTps.textContent = tps.toFixed(2);
      setPhase('SOLVED');
      logSolve(recogSec, execSec, solveMoves);

      if (autoChain) {
        liveAlgEl.textContent = 'Solved! Chaining next scramble (Green Front)...';
        autoNextTimer = window.setTimeout(() => {
          void prepareNextCase();
        }, 1100);
      }
    }
  }
}

function onCubeEvent(event: GanCubeEvent) {
  if (event.type === 'MOVE') {
    const displayMove = remapMoveForOrientation(event.move, orientation);
    handleMove(displayMove, event.move);
  } else if (event.type === 'GYRO') {
    cube3d.applyGyroQuaternion(event.quaternion);
  } else if (event.type === 'FACELETS') {
    if (performance.now() < resetIgnoreUntil) return;
    const changed = event.facelets !== hardwareFacelets;
    if (!changed && !needsInitialChain) return;

    hardwareFacelets = event.facelets;
    cube3d.setFacelets(getCurrentDisplayFacelets());

    if (needsInitialChain && phase === 'SCRAMBLE') {
      needsInitialChain = false;
      void rechainCurrentTarget();
    }
  } else if (event.type === 'BATTERY') {
    batteryBadge.textContent = `${event.batteryLevel}%`;
  }
}

connectBtn.addEventListener('click', async () => {
  try {
    connectBtn.disabled = true;
    btStatus.textContent = 'Pairing...';
    const mac = macInput.value.trim();
    localStorage.setItem('gan_mac', mac);
    needsInitialChain = true;
    conn = await connectGanI4(onCubeEvent, mac);
    btDot.classList.add('connected');
    btStatus.textContent = conn.deviceName || 'GAN i4 Connected';
    connectBtn.textContent = 'Connected';
  } catch (err) {
    console.error(err);
    needsInitialChain = false;
    btStatus.textContent = 'Connection Failed';
    connectBtn.disabled = false;
  }
});

resetSolvedBtn.addEventListener('click', async () => {
  resetIgnoreUntil = performance.now() + 1500;
  needsInitialChain = false;
  hardwareFacelets = SOLVED_FACELETS;
  cube3d.setFacelets(getCurrentDisplayFacelets());

  if (conn) {
    try {
      await conn.sendCubeCommand({ type: 'REQUEST_RESET' });
    } catch (err) {
      console.error('Hardware reset failed:', err);
    }
  }

  liveAlgEl.textContent = 'Cube reset to solved! Rebuilding scramble...';
  await rechainCurrentTarget();
});

recenterGyroBtn.addEventListener('click', () => cube3d.recenterGyro());

document.getElementById('mode-tabs')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-mode]') as HTMLButtonElement | null;
  if (!btn) return;
  document.querySelectorAll('#mode-tabs button').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  mode = btn.dataset.mode as TrainerMode;
  void prepareNextCase();
});

subsetPills.addEventListener('click', (e) => {
  if (mode === 'xcross') return;
  const btn = (e.target as HTMLElement).closest('button[data-group]') as HTMLButtonElement | null;
  if (!btn) return;
  const grp = btn.dataset.group!;
  const set = selectedSubsets[mode];
  const allGroups = getGroupsForMode(mode).map((g) => g.group);

  // First click when "All" is active isolates that subset for quick drilling
  if (set.size === 0) {
    set.add(grp);
  } else if (set.has(grp)) {
    set.delete(grp);
    if (set.size === 0) {
      // Back to all
    }
  } else {
    set.add(grp);
    if (set.size === allGroups.length) set.clear();
  }
  void prepareNextCase();
});

document.getElementById('subset-all-btn')!.addEventListener('click', () => {
  if (mode === 'xcross') return;
  selectedSubsets[mode].clear();
  void prepareNextCase();
});

document.getElementById('depth-pills')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-depth]') as HTMLButtonElement | null;
  if (!btn) return;
  document.querySelectorAll('#depth-pills button').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  xcrossDepth = Number(btn.dataset.depth);
  void prepareNextCase();
});

document.getElementById('slot-pills')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-slot]') as HTMLButtonElement | null;
  if (!btn) return;
  document.querySelectorAll('#slot-pills button').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  targetSlot = btn.dataset.slot as TargetSlotOption;
  void prepareNextCase();
});

orientationSelect.addEventListener('change', () => {
  orientation = orientationSelect.value as OrientationMode;
  cube3d.recenterGyro();
  cube3d.setFacelets(getCurrentDisplayFacelets());
  void prepareNextCase();
});

gyroToggle.addEventListener('change', () => cube3d.setGyroEnabled(gyroToggle.checked));
autoNextToggle.addEventListener('change', () => { autoChain = autoNextToggle.checked; });
cnToggle.addEventListener('change', () => { colorNeutral = cnToggle.checked; });
aufToggle.addEventListener('change', () => { strictAUF = aufToggle.checked; });
document.getElementById('next-case-btn')!.addEventListener('click', () => void prepareNextCase());
document.getElementById('hint-btn')!.addEventListener('click', () => hintBar.classList.toggle('hidden'));

document.querySelectorAll<HTMLButtonElement>('[data-sim]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const displayMove = btn.dataset.sim!;
    const hwMove = remapMoveForOrientation(displayMove, orientation);
    handleMove(displayMove, hwMove);
  });
});

document.getElementById('auto-scramble-btn')!.addEventListener('click', () => {
  hardwareFacelets = targetHardwareFacelets;
  cube3d.setFacelets(getCurrentDisplayFacelets());
  scrambleQueue = [];
  readyAt = performance.now();
  setPhase('READY');
  renderScrambleBar();
  liveAlgEl.textContent = 'Simulated scramble applied! Solve now.';
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && document.activeElement !== macInput) {
    e.preventDefault();
    void prepareNextCase();
  }
});

renderReferenceBannerAndSlots();
void prepareNextCase();
