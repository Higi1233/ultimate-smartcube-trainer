import './style.css';
import type { GanCubeConnection, GanCubeEvent } from 'gan-web-bluetooth';
import { connectGanI4, cubeTimestampLinearFit } from './cube/ganConnection';
import { checkGoal, type TrainerMode } from './cube/goalDetectors';
import {
  advanceScrambleQueue,
  applyMove,
  getOrientedFacelets,
  ORIENTATION_SPECS,
  type OrientationMode,
  pushCompressedMove,
  type QueueMove,
  remapMoveForOrientation,
  SOLVED_FACELETS,
  targetHardwareFromUserAlg,
} from './cube/cubeEngine';
import { CASE_BANK, getGroupsForMode } from './cube/cases';
import { generateXCross, type TargetSlotOption } from './cube/xcrossGen';
import { SmartCube3D } from './cube/cube3d';
import { soundFX } from './cube/audio';
import {
  computeModeKPIs,
  loadHistory,
  loadSettings,
  pickSmartCase,
  saveHistory,
  saveSettings,
  type SolveRecord,
} from './cube/statsStore';

type Phase = 'SCRAMBLE' | 'READY' | 'SOLVING' | 'SOLVED';
type MovePacket = Extract<GanCubeEvent, { type: 'MOVE' }>;

const settings = loadSettings();
let history: SolveRecord[] = loadHistory();

let conn: GanCubeConnection | null = null;
let mode: TrainerMode = settings.mode;
let orientation: OrientationMode = settings.orientation;
let colorNeutral = settings.colorNeutral;
let strictAUF = settings.strictAUF;
let autoChain = settings.autoChain;
let smartSRS = settings.smartSRS;
let xcrossDepth = settings.xcrossDepth;
let targetSlot: TargetSlotOption = settings.targetSlot;
soundFX.enabled = settings.sound;

const selectedSubsets: Record<Exclude<TrainerMode, 'xcross'>, Set<string>> = {
  zbls: new Set(),
  oll: new Set(),
  pll: new Set(),
  zbll: new Set(),
};

let hardwareFacelets = SOLVED_FACELETS;
let targetHardwareFacelets = SOLVED_FACELETS;
let startDisplayFacelets = SOLVED_FACELETS;
let currentSetupFromSolved = '';
let currentCaseId = '';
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
let solveHardwarePackets: MovePacket[] = [];
let solveLocalTimestamps: number[] = [];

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
const srsToggle = document.getElementById('srs-toggle') as HTMLInputElement;
const soundToggle = document.getElementById('sound-toggle') as HTMLInputElement;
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
const mRecogLabel = mRecog.previousElementSibling as HTMLElement | null;
const mExec = document.getElementById('m-exec')!;
const mMoves = document.getElementById('m-moves')!;
const mTps = document.getElementById('m-tps')!;
const liveAlgEl = document.getElementById('live-alg')!;
const historyList = document.getElementById('history-list')!;

const kpiCount = document.getElementById('kpi-count')!;
const kpiBest = document.getElementById('kpi-best')!;
const kpiAo5 = document.getElementById('kpi-ao5')!;
const kpiAo12 = document.getElementById('kpi-ao12')!;
const kpiMean = document.getElementById('kpi-mean')!;
const kpiTps = document.getElementById('kpi-tps')!;

const cube3d = new SmartCube3D(document.getElementById('cube-mount')!);

function persistSettings() {
  saveSettings({
    mac: macInput.value.trim() || settings.mac,
    mode,
    orientation,
    xcrossDepth,
    targetSlot,
    gyro: gyroToggle.checked,
    autoChain,
    colorNeutral,
    strictAUF,
    sound: soundFX.enabled,
    smartSRS,
  });
}

function hydrateControlsFromSettings() {
  macInput.value = settings.mac;
  orientationSelect.value = orientation;
  gyroToggle.checked = settings.gyro;
  cube3d.setGyroEnabled(settings.gyro);
  autoNextToggle.checked = autoChain;
  srsToggle.checked = smartSRS;
  soundToggle.checked = soundFX.enabled;
  cnToggle.checked = colorNeutral;
  aufToggle.checked = strictAUF;

  document.querySelectorAll<HTMLButtonElement>('#mode-tabs button').forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === mode);
  });
  document.querySelectorAll<HTMLButtonElement>('#depth-pills button').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.depth) === xcrossDepth);
  });
  document.querySelectorAll<HTMLButtonElement>('#slot-pills button').forEach((b) => {
    b.classList.toggle('active', b.dataset.slot === targetSlot);
  });
}

function setDisconnectedUI(statusText = 'Disconnected') {
  conn = null;
  needsInitialChain = false;
  btDot.classList.remove('connected');
  btStatus.textContent = statusText;
  batteryBadge.textContent = '--%';
  connectBtn.textContent = 'Connect Smart Cube';
  connectBtn.classList.remove('danger');
  connectBtn.classList.add('primary');
  connectBtn.disabled = false;
}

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

function fmtSec(v: number | null): string {
  return v === null ? '—' : `${v.toFixed(2)}s`;
}

function renderKPIsAndHistory() {
  const kpi = computeModeKPIs(history, mode);
  kpiCount.textContent = String(kpi.count);
  kpiBest.textContent = fmtSec(kpi.best);
  kpiAo5.textContent = fmtSec(kpi.ao5);
  kpiAo12.textContent = fmtSec(kpi.ao12);
  kpiMean.textContent = fmtSec(kpi.mean);
  kpiTps.textContent = kpi.avgTps === null ? '—' : kpi.avgTps.toFixed(2);

  const modeRecords = history.filter((r) => r.mode === mode).slice(0, 60);
  if (modeRecords.length === 0) {
    historyList.innerHTML = `<p class="empty">Complete a ${mode.toUpperCase()} rep to see hardware-timed stats and 3D replay.</p>`;
    return;
  }

  historyList.innerHTML = modeRecords
    .map((r) => {
      const isXCross = r.mode === 'xcross';
      const optMark = isXCross && r.targetDepth && r.moves.length <= r.targetDepth ? ' ✓' : '';
      const preLine = isXCross
        ? `Insp ${r.preSec.toFixed(2)}s · ${r.moves.length}m HTM${optMark} (${r.tps.toFixed(2)} TPS)`
        : `Recog ${r.preSec.toFixed(2)}s · Exec ${r.execSec.toFixed(2)}s · ${r.moves.length}m (${r.tps.toFixed(2)} TPS)`;
      const refLabel = isXCross ? 'Ref' : 'Best';
      const pauseTag = r.pauses > 0 ? `<span class="pause-tag">${r.pauses} pause${r.pauses > 1 ? 's' : ''} >300ms</span>` : '<span></span>';

      return `
        <div class="history-item">
          <div class="history-top">
            <span>${r.caseName}</span>
            <span class="history-time">${r.headlineSec.toFixed(2)}s</span>
          </div>
          <div class="history-sub">${preLine}</div>
          <div class="history-sub">You: ${r.moves.join(' ')}</div>
          <div class="history-sub">${refLabel}: ${r.refAlg}</div>
          <div class="history-actions">
            ${pauseTag}
            <button class="mini-btn" data-replay-id="${r.id}">▶ Replay 3D</button>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderSubsetBar() {
  if (mRecogLabel) {
    mRecogLabel.textContent = mode === 'xcross' ? 'Insp' : 'Recog';
  }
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
    <span style="color: var(--muted); text-transform: uppercase; font-size: 0.72rem; letter-spacing: 0.08em;">Scramble Hold:</span>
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
  phasePill.textContent = next === 'READY' && mode === 'xcross' ? 'INSPECT' : next;
  phasePill.className = 'phase-pill';
  if (next === 'READY') phasePill.classList.add('ready');
  if (next === 'SOLVING' || next === 'SOLVED') phasePill.classList.add('solving');
}

function tickReady() {
  if (phase !== 'READY') return;
  const elapsed = (performance.now() - readyAt) / 1000;
  mRecog.textContent = `${elapsed.toFixed(1)}s`;
  rafId = requestAnimationFrame(tickReady);
}

function enterReadyPhase(message: string) {
  cancelAnimationFrame(rafId);
  scrambleQueue = [];
  readyAt = performance.now();
  startDisplayFacelets = getCurrentDisplayFacelets();
  setPhase('READY');
  liveAlgEl.textContent = message;
  renderScrambleBar();
  soundFX.playReady();
  tickReady();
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
  cancelAnimationFrame(rafId);
  cube3d.cancelReplay();
  setPhase('SCRAMBLE');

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
    enterReadyPhase('Target reached! Make your first turn to start timer.');
  } else {
    const spec = ORIENTATION_SPECS[orientation];
    liveAlgEl.textContent =
      hardwareFacelets === SOLVED_FACELETS
        ? `Hold ${spec.topColor} Top & Green Front, then follow the highlighted moves...`
        : `Chained from current state — hold ${spec.topColor} Top & Green Front!`;
    renderScrambleBar();
  }
}

async function prepareNextCase() {
  if (autoNextTimer) {
    clearTimeout(autoNextTimer);
    autoNextTimer = null;
  }
  cancelAnimationFrame(rafId);
  cube3d.cancelReplay();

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
    currentCaseId = `xc-${gen.depth}-${gen.slot}`;
    currentCaseName = `XCross (${gen.depth}m · ${slotTag})`;
    currentHint = gen.referenceSolution;
    groupLabel = `XCROSS · ${gen.depth} MOVES · ${spec.bottomColor.toUpperCase()} CROSS`;
  } else {
    const pool = getFilteredPool(mode);
    const picked = pickSmartCase(pool, history, currentCaseId, smartSRS);
    const preAuf = mode === 'zbls' ? '' : ['', 'U', "U'", 'U2'][Math.floor(Math.random() * 4)];
    currentSetupFromSolved = preAuf ? `${picked.setup} ${preAuf}` : picked.setup;
    currentCaseId = picked.id;
    currentCaseName = picked.name;
    currentHint = picked.hint;
    currentAlt = picked.alt || '';
    currentHintMeta = `Smoothness ${picked.smoothness}/100 · ${picked.stm} STM`;
    groupLabel = `${mode.toUpperCase()} · ${picked.group}`;
  }

  targetHardwareFacelets = targetHardwareFromUserAlg(currentSetupFromSolved, orientation);

  caseGroupEl.textContent = groupLabel;
  caseNameEl.textContent = currentCaseName;
  const refPrefix = mode === 'xcross' ? 'Reference:' : 'Best Alg:';
  hintBar.innerHTML = `
    <div><strong>${refPrefix}</strong> ${currentHint}${currentHintMeta ? `<span class="ergo-badge">${currentHintMeta}</span>` : ''}</div>
    ${currentAlt ? `<div class="alt-line"><strong>Alt:</strong> ${currentAlt}</div>` : ''}
  `;
  hintBar.classList.add('hidden');

  renderSubsetBar();
  renderReferenceBannerAndSlots();
  renderKPIsAndHistory();
  cube3d.setDisplayMode(mode, targetSlot);
  cube3d.setFacelets(getCurrentDisplayFacelets());

  solveMoves = [];
  solveHardwarePackets = [];
  solveLocalTimestamps = [];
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

// Compute jitter-free execution duration & pause count using GAN hardware timestamps when available
function computePrecisionMetrics(fallbackExecSec: number): { execSec: number; pauses: number } {
  let timestamps: number[] = [];

  if (solveHardwarePackets.length >= 2) {
    try {
      const fitted = cubeTimestampLinearFit(solveHardwarePackets);
      const valid = fitted
        .map((m) => m.localTimestamp)
        .filter((t): t is number => typeof t === 'number' && Number.isFinite(t));
      if (valid.length >= 2) timestamps = valid;
    } catch {
      timestamps = [];
    }
  }

  if (timestamps.length < 2) {
    timestamps = solveLocalTimestamps;
  }

  let pauses = 0;
  for (let i = 1; i < timestamps.length; i++) {
    if (timestamps[i] - timestamps[i - 1] > 300) pauses++;
  }

  if (timestamps.length >= 2) {
    const fittedSec = (timestamps[timestamps.length - 1] - timestamps[0]) / 1000;
    if (fittedSec > 0.04 && fittedSec < 600) {
      return { execSec: fittedSec, pauses };
    }
  }
  return { execSec: fallbackExecSec, pauses };
}

function handleMove(displayMove: string, hardwareMove: string, rawPacket?: MovePacket) {
  hardwareFacelets = applyMove(hardwareFacelets, hardwareMove);
  cube3d.animateMove(displayMove, getCurrentDisplayFacelets());

  if (phase === 'SCRAMBLE') {
    const prevRecovery = scrambleQueue.filter((q) => q.isRecovery).length;
    scrambleQueue = advanceScrambleQueue(scrambleQueue, displayMove);
    const nextRecovery = scrambleQueue.filter((q) => q.isRecovery).length;

    if (nextRecovery > prevRecovery) {
      soundFX.playWrongMove();
      // Auto-rechain if user gets 5+ moves off-track during scrambling
      if (nextRecovery >= 5 && solverReady) {
        liveAlgEl.textContent = 'Off-track detected — auto-computing shorter path to target...';
        void rechainCurrentTarget();
        return;
      }
    }

    if (scrambleQueue.length === 0 || hardwareFacelets === targetHardwareFacelets) {
      enterReadyPhase('Target reached! Make your first turn to start timer.');
    } else {
      renderScrambleBar();
    }
    return;
  }

  const now = performance.now();

  if (phase === 'READY') {
    cancelAnimationFrame(rafId);
    firstMoveAt = now;
    const preSec = (firstMoveAt - readyAt) / 1000;
    mRecog.textContent = `${preSec.toFixed(2)}s`;
    setPhase('SOLVING');
    tickTimer();
  }

  if (phase === 'SOLVING') {
    solveMoves = pushCompressedMove(solveMoves, displayMove);
    solveLocalTimestamps.push(now);
    if (rawPacket) solveHardwarePackets.push(rawPacket);

    mMoves.textContent = String(solveMoves.length);
    liveAlgEl.textContent = solveMoves.join(' ');

    const candidates = getOrientedFacelets(hardwareFacelets, orientation, colorNeutral);
    const solved = candidates.some((f) => checkGoal(f, mode, { targetSlot, strictAUF }));

    if (solved) {
      cancelAnimationFrame(rafId);
      const preSec = (firstMoveAt - readyAt) / 1000;
      const fallbackExec = (now - firstMoveAt) / 1000;
      const { execSec, pauses } = computePrecisionMetrics(fallbackExec);
      const tps = execSec > 0 ? solveMoves.length / execSec : 0;
      const headlineSec = mode === 'xcross' ? execSec : preSec + execSec;

      timerDisplay.textContent = execSec.toFixed(2);
      mExec.textContent = `${execSec.toFixed(2)}s`;
      mTps.textContent = tps.toFixed(2);
      setPhase('SOLVED');
      soundFX.playSolved();

      const record: SolveRecord = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ts: Date.now(),
        mode,
        caseId: currentCaseId,
        caseName: currentCaseName,
        preSec,
        execSec,
        headlineSec,
        moves: [...solveMoves],
        tps,
        pauses,
        refAlg: currentHint,
        targetDepth: mode === 'xcross' ? xcrossDepth : undefined,
        startDisplayFacelets,
      };
      history.unshift(record);
      saveHistory(history);
      renderKPIsAndHistory();

      if (autoChain) {
        liveAlgEl.textContent = 'Solved! Chaining next scramble (Green Front)...';
        autoNextTimer = window.setTimeout(() => {
          void prepareNextCase();
        }, 1050);
      }
    }
  }
}

function onCubeEvent(event: GanCubeEvent) {
  if (event.type === 'MOVE') {
    const displayMove = remapMoveForOrientation(event.move, orientation);
    handleMove(displayMove, event.move, event);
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
  } else if (event.type === 'DISCONNECT') {
    setDisconnectedUI('Disconnected');
  }
}

connectBtn.addEventListener('click', async () => {
  if (conn) {
    try {
      connectBtn.disabled = true;
      connectBtn.textContent = 'Disconnecting...';
      await conn.disconnect();
    } catch (err) {
      console.error('Disconnect failed:', err);
    } finally {
      setDisconnectedUI('Disconnected');
    }
    return;
  }

  try {
    connectBtn.disabled = true;
    btStatus.textContent = 'Pairing...';
    const mac = macInput.value.trim();
    persistSettings();
    needsInitialChain = true;
    conn = await connectGanI4(onCubeEvent, mac);
    btDot.classList.add('connected');
    btStatus.textContent = conn.deviceName || 'Smart Cube Connected';
    connectBtn.textContent = 'Disconnect';
    connectBtn.classList.remove('primary');
    connectBtn.classList.add('danger');
    connectBtn.disabled = false;
  } catch (err) {
    console.error(err);
    setDisconnectedUI('Connection Failed');
  }
});

resetSolvedBtn.addEventListener('click', async () => {
  resetIgnoreUntil = performance.now() + 1500;
  needsInitialChain = false;
  hardwareFacelets = SOLVED_FACELETS;
  cube3d.cancelReplay();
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
document.getElementById('rechain-btn')!.addEventListener('click', () => void rechainCurrentTarget());

document.getElementById('mode-tabs')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-mode]') as HTMLButtonElement | null;
  if (!btn) return;
  document.querySelectorAll('#mode-tabs button').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  mode = btn.dataset.mode as TrainerMode;
  persistSettings();
  void prepareNextCase();
});

subsetPills.addEventListener('click', (e) => {
  if (mode === 'xcross') return;
  const btn = (e.target as HTMLElement).closest('button[data-group]') as HTMLButtonElement | null;
  if (!btn) return;
  const grp = btn.dataset.group!;
  const set = selectedSubsets[mode];
  const allGroups = getGroupsForMode(mode).map((g) => g.group);

  if (set.size === 0) set.add(grp);
  else if (set.has(grp)) set.delete(grp);
  else {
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
  persistSettings();
  void prepareNextCase();
});

document.getElementById('slot-pills')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-slot]') as HTMLButtonElement | null;
  if (!btn) return;
  document.querySelectorAll('#slot-pills button').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  targetSlot = btn.dataset.slot as TargetSlotOption;
  persistSettings();
  void prepareNextCase();
});

orientationSelect.addEventListener('change', () => {
  orientation = orientationSelect.value as OrientationMode;
  persistSettings();
  cube3d.recenterGyro();
  cube3d.setFacelets(getCurrentDisplayFacelets());
  void prepareNextCase();
});

gyroToggle.addEventListener('change', () => {
  cube3d.setGyroEnabled(gyroToggle.checked);
  persistSettings();
});
autoNextToggle.addEventListener('change', () => {
  autoChain = autoNextToggle.checked;
  persistSettings();
});
srsToggle.addEventListener('change', () => {
  smartSRS = srsToggle.checked;
  persistSettings();
});
soundToggle.addEventListener('change', () => {
  soundFX.enabled = soundToggle.checked;
  persistSettings();
});
cnToggle.addEventListener('change', () => {
  colorNeutral = cnToggle.checked;
  persistSettings();
});
aufToggle.addEventListener('change', () => {
  strictAUF = aufToggle.checked;
  persistSettings();
});
macInput.addEventListener('change', persistSettings);

document.getElementById('next-case-btn')!.addEventListener('click', () => void prepareNextCase());
document.getElementById('hint-btn')!.addEventListener('click', () => hintBar.classList.toggle('hidden'));

// 3D Solve Replay from Session Log
historyList.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-replay-id]') as HTMLButtonElement | null;
  if (!btn) return;
  const rec = history.find((r) => r.id === btn.dataset.replayId);
  if (!rec || !rec.startDisplayFacelets) return;
  liveAlgEl.textContent = `Replaying ${rec.caseName}: ${rec.moves.join(' ')}`;
  void cube3d.replaySolve(rec.startDisplayFacelets, rec.moves);
});

document.getElementById('clear-log-btn')!.addEventListener('click', () => {
  history = history.filter((r) => r.mode !== mode);
  saveHistory(history);
  renderKPIsAndHistory();
});

document.getElementById('export-csv-btn')!.addEventListener('click', () => {
  const rows = history.filter((r) => r.mode === mode);
  if (rows.length === 0) return;
  const header = 'Timestamp,Mode,Case,HeadlineSec,PreSec,ExecSec,MovesHTM,TPS,Pauses,YourAlg,RefAlg';
  const lines = rows.map((r) =>
    [
      new Date(r.ts).toISOString(),
      r.mode,
      `"${r.caseName}"`,
      r.headlineSec.toFixed(3),
      r.preSec.toFixed(3),
      r.execSec.toFixed(3),
      r.moves.length,
      r.tps.toFixed(2),
      r.pauses,
      `"${r.moves.join(' ')}"`,
      `"${r.refAlg}"`,
    ].join(',')
  );
  const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `smartcube-${mode}-session.csv`;
  a.click();
  URL.revokeObjectURL(url);
});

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
  enterReadyPhase('Simulated scramble applied! Solve now.');
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && document.activeElement !== macInput) {
    e.preventDefault();
    void prepareNextCase();
  }
});

hydrateControlsFromSettings();
renderReferenceBannerAndSlots();
renderKPIsAndHistory();
void prepareNextCase();
