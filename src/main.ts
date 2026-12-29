import './style.css';
import {
  connectSmartCubeAny,
  isWebBluetoothSupported,
  type UnifiedCubeConnection,
  type UnifiedCubeEvent,
  type UnifiedMovePacket,
} from './cube/smartCubeConnection';
import {
  getCloudConfig,
  getCloudUser,
  getLocalUpdatedAt,
  isCloudConfigured,
  pullAndMergeCloud,
  pushCloudPayload,
  saveCloudConfig,
  sendCloudOtp,
  signOutCloud,
  touchLocalUpdatedAt,
  verifyCloudOtp,
  type CloudPayload,
} from './cube/cloudSync';
import { computeSolveTelemetry, renderSplitTimelineHTML, type RawTurnSample } from './cube/telemetry';
import {
  CfopSessionTracker,
  GyroRotationTracker,
  renderCfopBreakdownHTML,
  type CfopStageSplit,
} from './cube/cfopTracker';
import {
  getLlAdvice,
  LlTransitionTracker,
  renderLlSplitHTML,
  type LlTransitionSplit,
} from './cube/llTracker';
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
import {
  BEGINNER_PRESETS,
  CASE_BANK,
  getGroupsForMode,
  getStyledCase,
  type AlgMode,
  type TrainerCase,
} from './cube/cases';
import type { TargetSlotOption } from './cube/xcrossGen';
import type { HandStyle } from './cube/algScorer';
import { SmartCube3D } from './cube/cube3d';
import { soundFX } from './cube/audio';
import { syncWakeLock, triggerHaptic } from './cube/wakeLock';
import {
  computeModeKPIs,
  exportBackupJSON,
  importBackupJSON,
  loadHistory,
  loadSettings,
  pickSmartCase,
  saveHistory,
  saveSettings,
  type ColorPalette,
  type SolveRecord,
} from './cube/statsStore';
import {
  calculateSolveXp,
  computeEngagement,
  renderTrendChartSVG,
  triggerCelebrationBurst,
} from './cube/engagement';
import {
  advanceGuidedQueue,
  buildGuidedQueue,
  chunkAlgorithm,
  formatDueLabel,
  getCaseProgress,
  getDueCasesForMode,
  getOrderedLearnCases,
  getRepStage,
  getSetMasterySummary,
  getTotalDueCount,
  isCaseDue,
  loadMasteryMap,
  reviewCaseFSRS,
  saveMasteryMap,
  type CaseProgress,
  type GuidedStep,
  type ReviewGrade,
} from './cube/algLearn';
import {
  getSmartSetupPlan,
  invalidateAlgGraphCache,
  isGoalSolvedForSetup,
  matchesTargetPattern,
  type SmartSetupPlan,
} from './cube/algSetup';
import {
  deleteCustomAlg,
  getCustomAlg,
  loadCustomAlgs,
  saveCustomAlgs,
  setCustomAlg,
  validateAlgForCase,
} from './cube/customAlgs';

type PageId = 'home' | 'train' | 'library' | 'learn' | 'stats' | 'settings';
type Phase = 'SCRAMBLE' | 'READY' | 'SOLVING' | 'SOLVED';
type MovePacket = UnifiedMovePacket;

const settings = loadSettings();
let history: SolveRecord[] = loadHistory();
let masteryMap: Record<string, CaseProgress> = loadMasteryMap();

let activePage: PageId = 'home';
let conn: UnifiedCubeConnection | null = null;
let cloudUserEmail: string | null = null;
let cloudPushTimer: number | null = null;
let cloudSyncInFlight = false;
let mode: TrainerMode = settings.mode;
let orientation: OrientationMode = settings.orientation;
let colorNeutral = settings.colorNeutral;
let strictAUF = settings.strictAUF;
let autoChain = settings.autoChain;
let smartAlgSetup = settings.smartAlgSetup;
let wcaInspection = settings.wcaInspection;
let blindExecute = settings.blindExecute;
let metronomeEnabled = settings.metronomeEnabled;
let metronomeBpm = settings.metronomeBpm;
let strictDueGate = settings.strictDueGate;
let flashRecog = settings.flashRecog;
let flashWindowMs = settings.flashWindowMs;
let flashHiddenNow = false;
let flashTimer: number | null = null;
let inspCueStage = 0;
let permDoneBeforeAuf = false;
let currentLlOllName = '';
let currentLlPllName = '';
const llTracker = new LlTransitionTracker();
let smartSRS = settings.smartSRS;
let dailyGoal = settings.dailyGoal;
let showSim = settings.showSim;
let manualMode = settings.manualMode;
let handStyle: HandStyle = settings.handStyle;
let colorPalette: ColorPalette = settings.colorPalette;
let crossDepth = settings.crossDepth;
let xcrossDepth = settings.xcrossDepth;
let targetSlot: TargetSlotOption = settings.targetSlot;
soundFX.enabled = settings.sound;

let libMode: AlgMode = 'oll';
let libGroupFilter = 'ALL';
let statsMode: TrainerMode = mode;

// Learn Dojo state
let learnMode: AlgMode = 'oll';
let learnCaseList: TrainerCase[] = [];
let learnCaseIndex = 0;
let learnTargetReps = 8;
let learnPhase: 'SCRAMBLE' | 'EXECUTE' = 'SCRAMBLE';
let learnScrambleQueue: QueueMove[] = [];
let learnSetupPlan: SmartSetupPlan | null = null;
let learnSetupTokens: string[] = [];
let learnSetupGuidedQueue: GuidedStep[] = [];
let learnSetupHasSlice = false;
let learnSelfLoopGoal: 'TO_SOLVED' | 'TO_CASE' = 'TO_SOLVED';
let learnTargetHardware = SOLVED_FACELETS;
let learnStartDisplay = SOLVED_FACELETS;
let learnGuidedQueue: GuidedStep[] = [];
let learnHasSlice = false;
let learnPeekedThisRep = false;
let learnPeekingNow = false;
let learnRepStartedAt = 0;
let learnDemoHighlightIdx = -1;
let learnAutoTimer: number | null = null;
let learnInDueQueue = false;
let learnRecording = false;
let learnRecordedMoves: string[] = [];

// Train Smart Alg Setup state
let currentTrainCase: TrainerCase | null = null;
let trainSmartPlan: SmartSetupPlan | null = null;
let trainSmartTokens: string[] = [];
let trainSmartGuidedQueue: GuidedStep[] = [];
let trainSmartHasSlice = false;

const selectedSubsets: Record<AlgMode, Set<string>> = {
  f2l: new Set(),
  zbls: new Set(),
  oll: new Set(),
  pll: new Set(),
  zbll: new Set(),
};
const active2LookPreset: Record<AlgMode, boolean> = {
  f2l: false,
  zbls: false,
  oll: false,
  pll: false,
  zbll: false,
};
const activeLearnedOnly: Record<AlgMode, boolean> = {
  f2l: false,
  zbls: false,
  oll: false,
  pll: false,
  zbll: false,
};
const activeDueOnly: Record<AlgMode, boolean> = {
  f2l: false,
  zbls: false,
  oll: false,
  pll: false,
  zbll: false,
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
let currentOptimalSolutions: string[] = [];
let masteryLocked = false;
let scrambleQueue: QueueMove[] = [];
let phase: Phase = 'SCRAMBLE';

let readyAt = 0;
let firstMoveAt = 0;
let rafId = 0;
let autoNextTimer: number | null = null;
let solveMoves: string[] = [];
let solveTurnSamples: RawTurnSample[] = [];

// Manual Stackmat Timer hold state
let manualHoldTimer: number | null = null;
let manualArmed = false;
let manualJustStoppedAt = 0;

let needsInitialChain = false;
let resetIgnoreUntil = 0;

const solverWorker = new Worker(new URL('./cube/solverWorker.ts', import.meta.url), {
  type: 'module',
});
let solverReady = false;
let chainReqId = 0;
let latestChainToken = 0;
const pendingChains = new Map<number, (alg: string) => void>();
const pendingFull = new Map<number, (targetFacelets: string) => void>();
const cfopTracker = new CfopSessionTracker();
const gyroRotTracker = new GyroRotationTracker();
let lastBottleneckMode: TrainerMode = 'f2l';
const pendingCross = new Map<number, (res: { depth: number; setupFromSolved: string; optimalSolutions: string[] }) => void>();
const pendingXCross = new Map<number, (res: { slot: 'FR' | 'FL' | 'BR' | 'BL'; depth: number; setupFromSolved: string; optimalSolutions: string[] }) => void>();

// DOM refs
const btDot = document.getElementById('bt-dot')!;
const btStatus = document.getElementById('bt-status')!;
const batteryBadge = document.getElementById('battery-badge')!;
const solverBadge = document.getElementById('solver-badge')!;
const navStreakPill = document.getElementById('nav-streak-pill')!;
const navGoalPill = document.getElementById('nav-goal-pill')!;
const navCloudPill = document.getElementById('nav-cloud-pill') as HTMLButtonElement;
const navDuePill = document.getElementById('nav-due-pill') as HTMLButtonElement;
const cloudStatusBadge = document.getElementById('cloud-status-badge')!;
const cloudLastSync = document.getElementById('cloud-last-sync')!;
const cloudSignedOutBox = document.getElementById('cloud-signed-out-box')!;
const cloudSignedInBox = document.getElementById('cloud-signed-in-box')!;
const cloudEmailInput = document.getElementById('cloud-email-input') as HTMLInputElement;
const cloudOtpRow = document.getElementById('cloud-otp-row')!;
const cloudOtpInput = document.getElementById('cloud-otp-input') as HTMLInputElement;
const cloudSendOtpBtn = document.getElementById('cloud-send-otp-btn') as HTMLButtonElement;
const cloudVerifyOtpBtn = document.getElementById('cloud-verify-otp-btn') as HTMLButtonElement;
const cloudUserEmailEl = document.getElementById('cloud-user-email')!;
const cloudSyncNowBtn = document.getElementById('cloud-sync-now-btn') as HTMLButtonElement;
const cloudSignoutBtn = document.getElementById('cloud-signout-btn') as HTMLButtonElement;
const cloudConfigDetails = document.getElementById('cloud-config-details') as HTMLDetailsElement;
const cloudUrlInput = document.getElementById('cloud-url-input') as HTMLInputElement;
const cloudKeyInput = document.getElementById('cloud-key-input') as HTMLInputElement;
const cloudSaveCfgBtn = document.getElementById('cloud-save-cfg-btn') as HTMLButtonElement;
const btNotice = document.getElementById('bt-notice')!;
const connectBtn = document.getElementById('connect-btn') as HTMLButtonElement;
const homeConnectBtn = document.getElementById('home-connect-btn') as HTMLButtonElement;
const settingsConnectBtn = document.getElementById('settings-connect-btn') as HTMLButtonElement;

const macInput = document.getElementById('mac-input') as HTMLInputElement;
const inputModeSelect = document.getElementById('input-mode-select') as HTMLSelectElement;
const handStyleSelect = document.getElementById('hand-style-select') as HTMLSelectElement;
const paletteSelect = document.getElementById('palette-select') as HTMLSelectElement;
const orientationSelect = document.getElementById('orientation-select') as HTMLSelectElement;
const dailyGoalSelect = document.getElementById('daily-goal-select') as HTMLSelectElement;
const gyroToggle = document.getElementById('gyro-toggle') as HTMLInputElement;
const smartSetupToggle = document.getElementById('smart-setup-toggle') as HTMLInputElement;
const autoNextToggle = document.getElementById('autonext-toggle') as HTMLInputElement;
const srsToggle = document.getElementById('srs-toggle') as HTMLInputElement;
const soundToggle = document.getElementById('sound-toggle') as HTMLInputElement;
const cnToggle = document.getElementById('cn-toggle') as HTMLInputElement;
const aufToggle = document.getElementById('auf-toggle') as HTMLInputElement;
const simToggle = document.getElementById('sim-toggle') as HTMLInputElement;
const simDrawer = document.getElementById('sim-drawer')!;
const manualQuickBtn = document.getElementById('manual-quick-btn') as HTMLButtonElement;
const manualPadBtn = document.getElementById('manual-pad-btn') as HTMLButtonElement;
const wcaQuickBtn = document.getElementById('wca-quick-btn') as HTMLButtonElement;
const blindQuickBtn = document.getElementById('blind-quick-btn') as HTMLButtonElement;
const metroQuickBtn = document.getElementById('metro-quick-btn') as HTMLButtonElement;
const metroBpmQuick = document.getElementById('metro-bpm-quick') as HTMLSelectElement;
const wcaToggle = document.getElementById('wca-toggle') as HTMLInputElement;
const blindToggle = document.getElementById('blind-toggle') as HTMLInputElement;
const metroToggle = document.getElementById('metro-toggle') as HTMLInputElement;
const metroBpmSelect = document.getElementById('metro-bpm-select') as HTMLSelectElement;
const flashQuickBtn = document.getElementById('flash-quick-btn') as HTMLButtonElement;
const flashMsQuick = document.getElementById('flash-ms-quick') as HTMLSelectElement;
const flashToggle = document.getElementById('flash-toggle') as HTMLInputElement;
const flashMsSelect = document.getElementById('flash-ms-select') as HTMLSelectElement;
const flashBarTrack = document.getElementById('flash-bar-track')!;
const flashBarFill = document.getElementById('flash-bar-fill') as HTMLElement;
const blindOverlay = document.getElementById('blind-overlay')!;
const blindOverlayTitle = document.getElementById('blind-overlay-title')!;
const blindOverlaySub = document.getElementById('blind-overlay-sub')!;
const flashReflashBtn = document.getElementById('flash-reflash-btn') as HTMLButtonElement;
const llCard = document.getElementById('ll-card')!;
const llCasePill = document.getElementById('ll-case-pill')!;
const llAdviceLine = document.getElementById('ll-advice-line')!;
const llBreakdownMount = document.getElementById('ll-breakdown-mount')!;
const statsLlCard = document.getElementById('stats-ll-card')!;
const statsLlTitle = document.getElementById('stats-ll-title')!;
const statsLlSub = document.getElementById('stats-ll-sub')!;
const statsLlMount = document.getElementById('stats-ll-mount')!;
const telemetryCard = document.getElementById('telemetry-card')!;
const telemetrySummary = document.getElementById('telemetry-summary')!;
const telemetryTimeline = document.getElementById('telemetry-timeline')!;
const cfopCard = document.getElementById('cfop-card')!;
const cfopRotPill = document.getElementById('cfop-rot-pill')!;
const cfopBottleneckLine = document.getElementById('cfop-bottleneck-line')!;
const cfopDrillBtn = document.getElementById('cfop-drill-btn') as HTMLButtonElement;
const cfopBreakdownMount = document.getElementById('cfop-breakdown-mount')!;
const statsCfopCard = document.getElementById('stats-cfop-card')!;
const statsCfopMount = document.getElementById('stats-cfop-mount')!;
const statsCfopSub = document.getElementById('stats-cfop-sub')!;

const xcrossBar = document.getElementById('xcross-bar')!;
const slotCtxGroup = document.getElementById('slot-ctx-group')!;
const subsetBar = document.getElementById('subset-bar')!;
const subsetLabel = document.getElementById('subset-label')!;
const subsetPills = document.getElementById('subset-pills')!;
const subset2LookBtn = document.getElementById('subset-2look-btn') as HTMLButtonElement;
const subsetDueBtn = document.getElementById('subset-due-btn') as HTMLButtonElement;
const subsetLearnedBtn = document.getElementById('subset-learned-btn') as HTMLButtonElement;
const trainLearnBtn = document.getElementById('train-learn-btn') as HTMLButtonElement;
const activeCountBadge = document.getElementById('active-count-badge')!;

const caseGroupEl = document.getElementById('case-group')!;
const caseNameEl = document.getElementById('case-name')!;
const refBanner = document.getElementById('ref-banner')!;
const trainSmartSetupBar = document.getElementById('train-smart-setup-bar')!;
const trainSmartSetupLabel = document.getElementById('train-smart-setup-label')!;
const scrambleBar = document.getElementById('scramble-bar')!;
const hintBar = document.getElementById('hint-bar')!;
const diagnosticCard = document.getElementById('diagnostic-card')!;
const diagTitle = document.getElementById('diag-title')!;
const diagYourSolve = document.getElementById('diag-your-solve')!;
const diagOptList = document.getElementById('diag-opt-list')!;
const phasePill = document.getElementById('phase-pill')!;
const timerDisplay = document.getElementById('timer-display')!;
const mRecog = document.getElementById('m-recog')!;
const mRecogLabel = mRecog.previousElementSibling as HTMLElement | null;
const mExec = document.getElementById('m-exec')!;
const mMoves = document.getElementById('m-moves')!;
const mTps = document.getElementById('m-tps')!;
const liveAlgEl = document.getElementById('live-alg')!;
const toastContainer = document.getElementById('toast-container')!;

const trainCubeSlot = document.getElementById('train-cube-slot')!;
const learnCubeSlot = document.getElementById('learn-cube-slot')!;
const cubeViewport = document.getElementById('cube-viewport')!;

const libSearch = document.getElementById('lib-search') as HTMLInputElement;
const libSort = document.getElementById('lib-sort') as HTMLSelectElement;
const libGroupPills = document.getElementById('lib-group-pills')!;
const libCount = document.getElementById('lib-count')!;
const libGrid = document.getElementById('lib-grid')!;

// Learn Dojo DOM refs
const learnProgressLabel = document.getElementById('learn-progress-label')!;
const learnProgressFill = document.getElementById('learn-progress-fill') as HTMLElement;
const learnRepsTargetSelect = document.getElementById('learn-reps-target-select') as HTMLSelectElement;
const learnCaseSelect = document.getElementById('learn-case-select') as HTMLSelectElement;
const learnCaseGroup = document.getElementById('learn-case-group')!;
const learnCaseName = document.getElementById('learn-case-name')!;
const learnStatusBadge = document.getElementById('learn-status-badge')!;
const learnStageBadge = document.getElementById('learn-stage-badge')!;
const learnStageHint = document.getElementById('learn-stage-hint')!;
const learnRepDots = document.getElementById('learn-rep-dots')!;
const learnSetupLabel = document.getElementById('learn-setup-label')!;
const learnSwitchPartnerBtn = document.getElementById('learn-switch-partner-btn') as HTMLButtonElement;
const learnScrambleBar = document.getElementById('learn-scramble-bar')!;
const learnAlgGuide = document.getElementById('learn-alg-guide')!;
const learnAltBox = document.getElementById('learn-alt-box')!;
const learnPeekBtn = document.getElementById('learn-peek-btn') as HTMLButtonElement;
const learnLiveFeedback = document.getElementById('learn-live-feedback')!;
const learnManualDoneBtn = document.getElementById('learn-manual-done-btn') as HTMLButtonElement;
const learnMarkMasteredBtn = document.getElementById('learn-mark-mastered-btn') as HTMLButtonElement;
const learnDueGateBar = document.getElementById('learn-due-gate-bar')!;
const learnDueGateTitle = document.getElementById('learn-due-gate-title')!;
const learnDueGateSub = document.getElementById('learn-due-gate-sub')!;
const learnStartDueBtn = document.getElementById('learn-start-due-btn') as HTMLButtonElement;
const learnExitDueBtn = document.getElementById('learn-exit-due-btn') as HTMLButtonElement;
const learnRecordBtn = document.getElementById('learn-record-btn') as HTMLButtonElement;
const learnRecorderCard = document.getElementById('learn-recorder-card')!;
const learnRecStatus = document.getElementById('learn-rec-status')!;
const learnCustomInput = document.getElementById('learn-custom-input') as HTMLInputElement;
const learnCustomVerify = document.getElementById('learn-custom-verify')!;
const learnRecSaveBtn = document.getElementById('learn-rec-save-btn') as HTMLButtonElement;
const learnRecResetBtn = document.getElementById('learn-rec-reset-btn') as HTMLButtonElement;
const dueGateToggle = document.getElementById('due-gate-toggle') as HTMLInputElement;

const kpiCount = document.getElementById('kpi-count')!;
const kpiBest = document.getElementById('kpi-best')!;
const kpiAo5 = document.getElementById('kpi-ao5')!;
const kpiAo12 = document.getElementById('kpi-ao12')!;
const kpiMean = document.getElementById('kpi-mean')!;
const kpiTps = document.getElementById('kpi-tps')!;
const trendChartMount = document.getElementById('trend-chart-mount')!;
const historyList = document.getElementById('history-list')!;

const cube3d = new SmartCube3D(document.getElementById('cube-mount')!);

function showToast(message: string, isPB = false) {
  const el = document.createElement('div');
  el.className = isPB ? 'toast pb' : 'toast';
  el.textContent = message;
  toastContainer.appendChild(el);
  window.setTimeout(() => el.remove(), 3100);
}

function getActiveDepth(): number {
  return mode === 'cross' ? crossDepth : xcrossDepth;
}

function persistSettings() {
  saveSettings({
    mac: macInput.value.trim(),
    mode,
    orientation,
    crossDepth,
    xcrossDepth,
    targetSlot,
    gyro: gyroToggle.checked,
    autoChain,
    colorNeutral,
    strictAUF,
    sound: soundFX.enabled,
    smartSRS,
    dailyGoal,
    showSim,
    manualMode,
    handStyle,
    colorPalette,
    smartAlgSetup,
    wcaInspection,
    blindExecute,
    metronomeEnabled,
    metronomeBpm,
    strictDueGate,
    flashRecog,
    flashWindowMs,
  });
  scheduleCloudPush();
}

function buildLocalCloudPayload(): CloudPayload {
  return {
    version: 3,
    updatedAt: getLocalUpdatedAt() || Date.now(),
    settings: loadSettings(),
    history,
    mastery: masteryMap,
    customAlgs: loadCustomAlgs(),
  };
}

function updateCloudUI(state: 'local' | 'syncing' | 'synced' | 'error', detail?: string) {
  navCloudPill.classList.remove('synced', 'syncing');
  if (state === 'syncing') {
    navCloudPill.classList.add('syncing');
    navCloudPill.textContent = '☁ Syncing...';
    cloudStatusBadge.textContent = 'Syncing...';
    cloudStatusBadge.className = 'badge';
  } else if (state === 'synced' && cloudUserEmail) {
    navCloudPill.classList.add('synced');
    navCloudPill.textContent = '☁ Synced';
    cloudStatusBadge.textContent = 'Cloud Synced';
    cloudStatusBadge.className = 'badge ready';
  } else if (state === 'error') {
    navCloudPill.textContent = '☁ Retry';
    cloudStatusBadge.textContent = 'Sync Error';
    cloudStatusBadge.className = 'badge';
  } else {
    navCloudPill.textContent = '☁ Local';
    cloudStatusBadge.textContent = isCloudConfigured() ? 'Ready to Sign In' : 'Local Only';
    cloudStatusBadge.className = 'badge';
  }

  if (detail) cloudLastSync.textContent = detail;

  const signedIn = Boolean(cloudUserEmail);
  cloudSignedOutBox.classList.toggle('hidden', signedIn);
  cloudSignedInBox.classList.toggle('hidden', !signedIn);
  if (cloudUserEmail) {
    cloudUserEmailEl.textContent = `Signed in as ${cloudUserEmail}`;
  }
}

function applyMergedCloudPayload(merged: CloudPayload) {
  history = merged.history;
  saveHistory(history);

  masteryMap = merged.mastery;
  saveMasteryMap(masteryMap);

  saveCustomAlgs(merged.customAlgs);
  invalidateAlgGraphCache();

  // Merge non-disruptive preferences from cloud
  const nextSettings = { ...loadSettings(), ...merged.settings };
  saveSettings(nextSettings);
  touchLocalUpdatedAt(merged.updatedAt);

  dailyGoal = nextSettings.dailyGoal;
  handStyle = nextSettings.handStyle;
  colorPalette = nextSettings.colorPalette;
  strictDueGate = nextSettings.strictDueGate;
  smartAlgSetup = nextSettings.smartAlgSetup;
  cube3d.setColorPalette(colorPalette);
  dailyGoalSelect.value = String(dailyGoal);
  handStyleSelect.value = handStyle;
  paletteSelect.value = colorPalette;
  dueGateToggle.checked = strictDueGate;
  smartSetupToggle.checked = smartAlgSetup;
  if (nextSettings.mac && !macInput.value.trim()) {
    macInput.value = nextSettings.mac;
  }

  renderEngagementBadges();
  if (activePage === 'home') renderHomeDashboard();
  if (activePage === 'library') renderLibrary();
  if (activePage === 'stats') renderStatsPage();
  if (activePage === 'learn') {
    learnCaseList = getOrderedLearnCases(learnMode, handStyle);
    renderLearnCurriculumChrome();
  }
}

function scheduleCloudPush() {
  touchLocalUpdatedAt();
  if (!cloudUserEmail || !isCloudConfigured()) return;
  if (cloudPushTimer !== null) clearTimeout(cloudPushTimer);
  cloudPushTimer = window.setTimeout(() => {
    cloudPushTimer = null;
    void pushNowToCloud();
  }, 1500);
}

async function pushNowToCloud() {
  if (!cloudUserEmail || cloudSyncInFlight) return;
  cloudSyncInFlight = true;
  updateCloudUI('syncing');
  try {
    await pushCloudPayload(buildLocalCloudPayload());
    const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    updateCloudUI('synced', `Last synced at ${t}`);
  } catch (err) {
    console.error('Cloud push failed:', err);
    updateCloudUI('error', 'Push failed — data stays safely saved locally.');
  } finally {
    cloudSyncInFlight = false;
  }
}

async function syncWithCloudNow(silent = false) {
  if (!cloudUserEmail || cloudSyncInFlight) return;
  cloudSyncInFlight = true;
  updateCloudUI('syncing');
  try {
    const { merged, hadRemote } = await pullAndMergeCloud(buildLocalCloudPayload());
    applyMergedCloudPayload(merged);
    const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    updateCloudUI('synced', `Last synced at ${t}`);
    if (!silent) {
      showToast(
        hadRemote
          ? `Cloud synced (${merged.history.length} solves merged)!`
          : 'Cloud profile initialized!',
        true
      );
    }
  } catch (err) {
    console.error('Cloud sync failed:', err);
    updateCloudUI('error', 'Check Supabase URL/Key or table RLS setup.');
    if (!silent) showToast('Cloud sync failed — check Settings');
  } finally {
    cloudSyncInFlight = false;
  }
}

async function initCloudSync() {
  const cfg = getCloudConfig();
  if (cfg.fromEnv) {
    cloudConfigDetails.classList.add('hidden');
  } else {
    cloudUrlInput.value = cfg.url;
    cloudKeyInput.value = cfg.anonKey;
  }

  const user = await getCloudUser();
  if (user?.email) {
    cloudUserEmail = user.email;
    updateCloudUI('synced', 'Restoring cloud session...');
    await syncWithCloudNow(true);
  } else {
    updateCloudUI('local');
  }
}

function syncManualUI() {
  inputModeSelect.value = manualMode ? 'manual' : 'smart';
  manualQuickBtn.classList.toggle('active-pill', manualMode);
  manualQuickBtn.textContent = manualMode ? 'Manual: ON' : 'Manual Timer';
  manualPadBtn.classList.toggle('hidden', !manualMode);
  learnManualDoneBtn.classList.toggle('hidden', !manualMode);
  syncProDrillUI();
  if (!manualMode) {
    manualPadBtn.className = 'manual-pad hidden';
  } else if (phase === 'SOLVING') {
    manualPadBtn.className = 'manual-pad running';
    manualPadBtn.textContent = 'Tap or Press Any Key to STOP';
  } else {
    manualPadBtn.className = 'manual-pad';
    manualPadBtn.textContent = 'Hold Spacebar or Press & Hold Here to Start';
  }
}

function isFlashEligibleMode(m: TrainerMode): boolean {
  return m === 'oll' || m === 'pll' || m === 'll' || m === 'zbll' || m === 'zbls';
}

function clearFlashWindow() {
  if (flashTimer !== null) {
    clearTimeout(flashTimer);
    flashTimer = null;
  }
  flashHiddenNow = false;
  flashBarTrack.classList.add('hidden');
}

function triggerFlashWindow() {
  clearFlashWindow();
  if (!flashRecog || activePage !== 'train' || !isFlashEligibleMode(mode)) return;
  cube3d.setTwoSidedLock(true);
  if (flashWindowMs <= 0) return; // 2-Sided Lock Only (no hiding)

  flashBarTrack.classList.remove('hidden');
  flashBarFill.style.transition = 'none';
  flashBarFill.style.transform = 'scaleX(1)';
  void flashBarFill.offsetWidth;
  flashBarFill.style.transition = `transform ${flashWindowMs}ms linear`;
  flashBarFill.style.transform = 'scaleX(0)';

  flashTimer = window.setTimeout(() => {
    flashTimer = null;
    flashBarTrack.classList.add('hidden');
    if (activePage === 'train' && (phase === 'READY' || phase === 'SOLVING')) {
      flashHiddenNow = true;
      syncBlindAndMetronome();
    }
  }, flashWindowMs);
}

function syncProDrillUI() {
  wcaQuickBtn.classList.toggle('active-pill', wcaInspection);
  blindQuickBtn.classList.toggle('active-pill', blindExecute);
  flashQuickBtn.classList.toggle('active-pill', flashRecog);
  flashQuickBtn.textContent = flashRecog
    ? flashWindowMs > 0
      ? `⚡ 2S ${flashWindowMs}ms`
      : '⚡ 2-Sided Lock'
    : '⚡ 2-Sided Flash';
  flashMsQuick.value = String(flashWindowMs);
  flashToggle.checked = flashRecog;
  flashMsSelect.value = String(flashWindowMs);
  metroQuickBtn.classList.toggle('active-pill', metronomeEnabled);
  metroQuickBtn.textContent = metronomeEnabled ? `♩ ${metronomeBpm} BPM` : '♩ Metronome';
  metroBpmQuick.value = String(metronomeBpm);
  wcaToggle.checked = wcaInspection;
  blindToggle.checked = blindExecute;
  metroToggle.checked = metronomeEnabled;
  metroBpmSelect.value = String(metronomeBpm);
}

function syncBlindAndMetronome() {
  const twoSidedActive =
    flashRecog &&
    activePage === 'train' &&
    isFlashEligibleMode(mode) &&
    (phase === 'READY' || phase === 'SOLVING');
  cube3d.setTwoSidedLock(twoSidedActive);

  const flashMask = twoSidedActive && flashWindowMs > 0 && flashHiddenNow;
  const blindMask = blindExecute && activePage === 'train' && phase === 'SOLVING';
  const shouldMask = flashMask || blindMask;

  cubeViewport.classList.toggle('blind-masked', shouldMask);
  blindOverlay.classList.toggle('hidden', !shouldMask);

  if (flashMask && !blindMask) {
    blindOverlayTitle.textContent = '2-SIDED FLASH';
    blindOverlaySub.textContent = 'Execute from 2-sided memory — or tap Re-Flash';
    flashReflashBtn.classList.remove('hidden');
  } else {
    blindOverlayTitle.textContent = 'BLIND EXECUTE';
    blindOverlaySub.textContent = 'Trust your inspection plan';
    flashReflashBtn.classList.add('hidden');
  }

  const shouldTick =
    metronomeEnabled && activePage === 'train' && (phase === 'READY' || phase === 'SOLVING');
  if (shouldTick) soundFX.startMetronome(metronomeBpm);
  else soundFX.stopMetronome();
}

function mountCubeForPage(page: PageId) {
  if (page === 'learn') {
    if (cubeViewport.parentElement !== learnCubeSlot) {
      learnCubeSlot.appendChild(cubeViewport);
    }
    requestAnimationFrame(() => cube3d.refreshSize());
  } else if (page === 'train') {
    if (cubeViewport.parentElement !== trainCubeSlot) {
      trainCubeSlot.appendChild(cubeViewport);
    }
    cube3d.setDisplayMode(mode, targetSlot);
    if (!manualMode) cube3d.setFacelets(getCurrentDisplayFacelets());
    requestAnimationFrame(() => cube3d.refreshSize());
  }
}

function navigateTo(page: PageId) {
  activePage = page;
  if (page !== 'train') document.body.classList.remove('zen-mode');
  if (learnAutoTimer) {
    clearTimeout(learnAutoTimer);
    learnAutoTimer = null;
  }

  document.querySelectorAll<HTMLElement>('.page').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `page-${page}`);
  });
  const navHighlight = page === 'learn' ? 'library' : page;
  document.querySelectorAll<HTMLButtonElement>('#nav-links button, #mobile-bottom-nav button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.page === navHighlight);
  });
  syncWakeLock(page === 'train' || page === 'learn' || Boolean(conn));
  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });

  if (window.location.hash !== `#${page}`) {
    window.history.replaceState(null, '', `#${page}`);
  }

  mountCubeForPage(page);
  syncBlindAndMetronome();

  if (page === 'home') renderHomeDashboard();
  if (page === 'library') renderLibrary();
  if (page === 'learn') void loadLearnCase();
  if (page === 'stats') {
    statsMode = mode;
    syncStatsTabs();
    renderStatsPage();
  }
}

function updateConnectButtons(connected: boolean, labelText?: string) {
  const btns = [connectBtn, homeConnectBtn, settingsConnectBtn];
  for (const b of btns) {
    b.disabled = false;
    b.textContent = labelText ?? (connected ? 'Disconnect' : 'Connect Smart Cube');
    b.classList.toggle('danger', connected);
    b.classList.toggle('primary', !connected && b !== homeConnectBtn);
    b.classList.toggle('ghost', !connected && b === homeConnectBtn);
  }
}

function setDisconnectedUI(statusText = 'Offline') {
  conn = null;
  needsInitialChain = false;
  btDot.classList.remove('connected');
  btStatus.textContent = statusText;
  batteryBadge.textContent = '';
  updateConnectButtons(false);
  syncWakeLock(activePage === 'train' || activePage === 'learn');
}

function getCurrentDisplayFacelets(): string {
  return getOrientedFacelets(hardwareFacelets, orientation, false)[0];
}

function getLearnedCasesForMode(m: AlgMode): TrainerCase[] {
  return CASE_BANK[m]
    .filter((c) => {
      const st = masteryMap[c.id]?.status;
      return st === 'learning' || st === 'mastered';
    })
    .map((c) => getStyledCase(c, handStyle));
}

function getFilteredPool(m: AlgMode): TrainerCase[] {
  const all = CASE_BANK[m].map((c) => getStyledCase(c, handStyle));
  if (activeDueOnly[m]) {
    const dueList = getDueCasesForMode(masteryMap, m, handStyle);
    if (dueList.length > 0) return dueList;
  }
  if (activeLearnedOnly[m]) {
    const learned = getLearnedCasesForMode(m);
    if (learned.length > 0) return learned;
  }
  const preset = BEGINNER_PRESETS[m];
  if (active2LookPreset[m] && preset) {
    return all.filter((c) => preset.ids.has(c.id));
  }
  const active = selectedSubsets[m];
  if (active.size === 0) return all;
  const filtered = all.filter((c) => active.has(c.group));
  return filtered.length > 0 ? filtered : all;
}

function fmtSec(v: number | null): string {
  return v === null ? '—' : `${v.toFixed(2)}s`;
}

function renderEngagementBadges() {
  const eng = computeEngagement(history);
  navStreakPill.textContent = `🔥 ${eng.streakDays}d`;
  navGoalPill.textContent = `${eng.todayCount}/${dailyGoal}`;
  const totalDue = getTotalDueCount(masteryMap);
  navDuePill.classList.toggle('hidden', totalDue === 0);
  navDuePill.textContent = `🧠 ${totalDue} due`;
  return eng;
}

function renderHomeDashboard() {
  const eng = renderEngagementBadges();
  document.getElementById('home-greeting-rank')!.textContent = `Lv. ${eng.level} · ${eng.title}`;
  document.getElementById('home-xp-label')!.textContent = `${eng.xp} XP · ${eng.progressPct}% to next rank`;
  document.getElementById('home-streak-val')!.textContent = `🔥 ${eng.streakDays} Day Streak`;
  (document.getElementById('home-xp-fill') as HTMLElement).style.width = `${eng.progressPct}%`;

  const ring = document.getElementById('home-today-ring')!;
  const circ = 314.16;
  const ratio = Math.min(1, eng.todayCount / Math.max(1, dailyGoal));
  ring.setAttribute('stroke-dashoffset', String((circ * (1 - ratio)).toFixed(1)));
  document.getElementById('home-today-count')!.textContent = String(eng.todayCount);
  document.getElementById('home-today-target')!.textContent = `/ ${dailyGoal} today`;
  document.getElementById('home-total-solves')!.textContent = String(history.length);

  const homeLearnPills = document.getElementById('home-learn-pills')!;
  const algModes: AlgMode[] = ['f2l', 'oll', 'pll', 'zbls', 'zbll'];
  homeLearnPills.innerHTML = algModes
    .map((m) => {
      const sum = getSetMasterySummary(masteryMap, m);
      const dueTxt = sum.due > 0 ? ` · ${sum.due} due` : '';
      return `<button class="accent sm" data-open-learn="${m}">🎓 ${m.toUpperCase()} (${sum.mastered}/${sum.total}${dueTxt})</button>`;
    })
    .join('');

  const cards: { id: TrainerMode; title: string; tag: string; desc: string; scope: string }[] = [
    { id: 'full', title: '3×3 Full CFOP', tag: 'Auto-Splits', desc: 'Random-state WCA solves with automatic Cross, F2L 1–4, OLL & PLL splits + bottleneck diagnosis.', scope: '7-Stage HUD' },
    { id: 'cross', title: 'Cross Trainer', tag: 'Beginner · 1–8m', desc: 'Exact optimal 1–8 move Cross drills with blindfold inspection and strict retry gate.', scope: 'Exact IDA*' },
    { id: 'f2l', title: 'F2L Trainer', tag: '41 Cases · Rotations', desc: 'All 41 rotationless-first F2L cases with Gyro y-rotation counter and Smart Alg Setups.', scope: `${CASE_BANK.f2l.length} Cases` },
    { id: 'xcross', title: 'XCross Trainer', tag: '1–8 Moves', desc: 'Progressive overload cross + 1st F2L slot targeting with exact optimal diagnostics.', scope: 'Exact IDA*' },
    { id: 'zbls', title: 'ZBLS Trainer', tag: 'Last Slot + EO', desc: 'Solve final F2L pair while orienting all four last-layer edges smoothly.', scope: `${CASE_BANK.zbls.length} Cases` },
    { id: 'oll', title: 'OLL Trainer', tag: '2-Look & Full', desc: 'Beginner 2-Look OLL preset plus all 57 fingertrick-ranked OLL algorithms.', scope: `${CASE_BANK.oll.length} Cases` },
    { id: 'pll', title: 'PLL Trainer', tag: '2-Look & Full', desc: 'Beginner 2-Look PLL preset plus all 21 tournament PLLs with Smart Alg Setups & Post-AUF tracking.', scope: `${CASE_BANK.pll.length} Cases` },
    { id: 'll', title: 'OLL → PLL Chain', tag: 'Transition + AUF', desc: 'Continuous OLL to PLL + Strict AUF runs measuring exact millisecond transition pause and Post-AUF.', scope: '1,197 Combos' },
    { id: 'zbll', title: 'ZBLL Trainer', tag: '1-Look LL', desc: 'Full COLL-grouped ZBLL vault with partner-alg setups and RH/LH/OH ranking.', scope: `${CASE_BANK.zbll.length} Cases` },
  ];

  const bento = document.getElementById('home-bento-grid')!;
  bento.innerHTML = cards
    .map((c) => {
      const kpi = computeModeKPIs(history, c.id);
      return `
        <button class="bento-card" data-launch-mode="${c.id}">
          <div class="bento-top">
            <span class="bento-tag">${c.tag}</span>
            <span class="muted" style="font-size:0.75rem">${c.scope}</span>
          </div>
          <h3>${c.title}</h3>
          <p>${c.desc}</p>
          <div class="bento-foot">
            <span>${kpi.count} solves</span>
            <strong>Best: ${fmtSec(kpi.best)}</strong>
          </div>
        </button>
      `;
    })
    .join('');

  const recentEl = document.getElementById('home-recent-list')!;
  const recent = history.slice(0, 4);
  if (recent.length === 0) {
    recentEl.innerHTML = `<div class="recent-card"><div><strong>No solves logged yet</strong><span>Launch any discipline or the Repetition Dojo above</span></div></div>`;
  } else {
    recentEl.innerHTML = recent
      .map(
        (r) => `
          <div class="recent-card">
            <div>
              <strong>${r.caseName}</strong>
              <span>${r.moves.length > 0 ? `${r.moves.length}m · ${r.tps.toFixed(2)} TPS` : 'Manual Timer'}</span>
            </div>
            <div class="recent-time">${r.headlineSec.toFixed(2)}s</div>
          </div>
        `
      )
      .join('');
  }
}

function renderLibrary() {
  const all = CASE_BANK[libMode].map((c) => getStyledCase(c, handStyle));
  const groups = getGroupsForMode(libMode);

  document.querySelectorAll<HTMLButtonElement>('#lib-mode-tabs button').forEach((b) => {
    b.classList.toggle('active', b.dataset.libMode === libMode);
  });

  const preset = BEGINNER_PRESETS[libMode];
  libGroupPills.innerHTML =
    `<button data-lib-group="ALL" class="${libGroupFilter === 'ALL' ? 'active' : ''}">All (${all.length})</button>` +
    (preset
      ? `<button data-lib-group="__2LOOK__" class="${libGroupFilter === '__2LOOK__' ? 'active' : ''}">${preset.label}</button>`
      : '') +
    groups
      .map(
        ({ group, count }) =>
          `<button data-lib-group="${group}" class="${libGroupFilter === group ? 'active' : ''}">${group} (${count})</button>`
      )
      .join('');

  const q = libSearch.value.trim().toLowerCase();
  let list = all.filter((c) => {
    if (libGroupFilter === '__2LOOK__' && preset && !preset.ids.has(c.id)) return false;
    else if (libGroupFilter !== 'ALL' && libGroupFilter !== '__2LOOK__' && c.group !== libGroupFilter) return false;
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.group.toLowerCase().includes(q) ||
      c.hint.toLowerCase().includes(q)
    );
  });

  if (libSort.value === 'smooth') list = [...list].sort((a, b) => b.smoothness - a.smoothness || a.stm - b.stm);
  else if (libSort.value === 'stm') list = [...list].sort((a, b) => a.stm - b.stm || b.smoothness - a.smoothness);

  const sum = getSetMasterySummary(masteryMap, libMode);
  libCount.textContent = `${list.length} cases · ${sum.mastered} mastered${sum.due > 0 ? ` · ${sum.due} due` : ''}`;

  const shown = list.slice(0, 120);
  libGrid.innerHTML =
    shown
      .map((c) => {
        const prog = getCaseProgress(masteryMap, c.id);
        const dueLabel = formatDueLabel(prog);
        const dueCls = isCaseDue(prog) ? 'due-text' : '';
        const customTag = c.isCustom ? '<span class="custom-star-badge">★ Custom</span>' : '';
        return `
          <div class="alg-card">
            <div class="alg-card-top">
              <strong><span class="mastery-dot ${prog.status}"></span>${c.name}${customTag}</strong>
              <span class="alg-meta">${c.smoothness}/100 · ${c.stm} STM</span>
            </div>
            <div class="alg-seq">${c.hint}</div>
            ${c.alt ? `<div class="alg-alt">${c.isCustom ? 'Default' : 'Alt'}: ${c.alt}</div>` : ''}
            <div class="alg-foot">
              <span>${c.group} · <span class="${dueCls}">${dueLabel}</span></span>
              <div class="alg-card-btns">
                <button class="primary sm" data-learn-id="${c.id}">🎓 Learn</button>
                <button class="ghost sm" data-practice-id="${c.id}">Drill</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('') +
    (list.length > 120
      ? `<div class="alg-card"><p class="muted">Showing first 120 of ${list.length} cases — filter by subset or search to narrow down.</p></div>`
      : '');
}

// Helper to render live-tracked Smart Alg Setup tokens inside a scramble bar
function renderGuidedSetupTokens(
  barEl: HTMLElement,
  tokens: string[],
  queue: GuidedStep[],
  hasSlice: boolean
) {
  const head = queue[0];
  let out = '';
  if (!manualMode && !hasSlice && head?.isRecovery) {
    out += `<span class="mv recovery">Undo: ${head.expectedMove}</span>`;
  }
  out += tokens
    .map((tok, idx) => {
      let cls = 'mv';
      if (!manualMode && !hasSlice && head) {
        if (idx < head.tokenIndex) cls = 'mv smart-done';
        else if (idx === head.tokenIndex && !head.isRecovery) cls = 'mv next';
      }
      return `<span class="${cls}">${tok}</span>`;
    })
    .join('');
  barEl.innerHTML = out;

  if (!manualMode) {
    const activeMv = barEl.querySelector('.mv.recovery, .mv.next') as HTMLElement | null;
    if (activeMv && window.innerWidth <= 768) {
      activeMv.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }
}

// =========================================================
// GUIDED ALGORITHM REPETITION DOJO LOGIC (WITH SMART SETUPS)
// =========================================================
function getCurrentLearnCase(): TrainerCase {
  if (learnCaseList.length === 0) {
    learnCaseList = getOrderedLearnCases(learnMode, handStyle);
  }
  const idx = Math.max(0, Math.min(learnCaseList.length - 1, learnCaseIndex));
  learnCaseIndex = idx;
  return learnCaseList[idx];
}

function openLearnDojo(targetMode: AlgMode, caseId?: string, startDueQueue = false) {
  learnMode = targetMode;
  learnRecording = false;
  learnRecordedMoves = [];
  learnRecorderCard.classList.add('hidden');
  learnCaseList = getOrderedLearnCases(learnMode, handStyle);

  const dueCases = getDueCasesForMode(masteryMap, learnMode, handStyle);
  if (startDueQueue && dueCases.length > 0) {
    learnInDueQueue = true;
    const idx = learnCaseList.findIndex((c) => c.id === dueCases[0].id);
    learnCaseIndex = idx >= 0 ? idx : 0;
  } else if (caseId) {
    learnInDueQueue = false;
    const idx = learnCaseList.findIndex((c) => c.id === caseId);
    learnCaseIndex = idx >= 0 ? idx : 0;
  } else if (strictDueGate && dueCases.length > 0) {
    learnInDueQueue = true;
    const idx = learnCaseList.findIndex((c) => c.id === dueCases[0].id);
    learnCaseIndex = idx >= 0 ? idx : 0;
  } else {
    learnInDueQueue = false;
    const firstUnmastered = learnCaseList.findIndex((c) => getCaseProgress(masteryMap, c.id).status !== 'mastered');
    learnCaseIndex = firstUnmastered >= 0 ? firstUnmastered : 0;
  }
  navigateTo('learn');
}

function renderLearnCurriculumChrome() {
  document.querySelectorAll<HTMLButtonElement>('#learn-mode-tabs button').forEach((b) => {
    b.classList.toggle('active', b.dataset.learnMode === learnMode);
  });

  const sum = getSetMasterySummary(masteryMap, learnMode);
  const pct = sum.total > 0 ? Math.round((sum.mastered / sum.total) * 100) : 0;
  learnProgressLabel.textContent = `${learnMode.toUpperCase()} Mastery: ${sum.mastered} / ${sum.total} Mastered (${sum.learning} Learning${sum.due > 0 ? ` · ${sum.due} Due` : ''})`;
  learnProgressFill.style.width = `${pct}%`;

  // Sync Due Review Gate Banner
  if (sum.due > 0) {
    learnDueGateBar.classList.remove('hidden');
    learnDueGateBar.classList.toggle('active-queue', learnInDueQueue);
    learnDueGateTitle.textContent = learnInDueQueue
      ? `🧠 Due Review Queue Active · ${sum.due} remaining`
      : `🧠 ${sum.due} ${learnMode.toUpperCase()} Review${sum.due > 1 ? 's' : ''} Due Today`;
    learnDueGateSub.textContent = learnInDueQueue
      ? 'Execute each overdue case cleanly from Blind Recall to push its next review interval forward.'
      : 'Clear your overdue FSRS retention checks before learning new algorithms.';
    learnStartDueBtn.classList.toggle('hidden', learnInDueQueue);
    learnExitDueBtn.classList.toggle('hidden', !learnInDueQueue);
  } else {
    learnInDueQueue = false;
    learnDueGateBar.classList.add('hidden');
  }

  const cur = getCurrentLearnCase();
  learnCaseSelect.innerHTML = learnCaseList
    .map((c, idx) => {
      const prog = getCaseProgress(masteryMap, c.id);
      const icon = isCaseDue(prog) ? '🧠 ' : prog.status === 'mastered' ? '✓ ' : prog.status === 'learning' ? '◐ ' : '○ ';
      const star = c.isCustom ? ' ★' : '';
      return `<option value="${idx}" ${idx === learnCaseIndex ? 'selected' : ''}>${icon}${c.name}${star} (${c.group})</option>`;
    })
    .join('');

  const prog = getCaseProgress(masteryMap, cur.id);
  const is2Look = BEGINNER_PRESETS[learnMode]?.ids.has(cur.id);
  learnCaseGroup.textContent = `${learnMode.toUpperCase()} · ${cur.group}${is2Look ? ' · 2-LOOK PRIORITY' : ''}${cur.isCustom ? ' · ★ CUSTOM ALG' : ''} · ${cur.stm} STM (${handStyle})`;
  learnCaseName.textContent = cur.name;
  learnRecordBtn.textContent = cur.isCustom ? '🎙 Edit My Alg' : '🎙 My Alg';

  const dueLbl = formatDueLabel(prog);
  learnStatusBadge.textContent =
    prog.status === 'mastered'
      ? `Mastered · ${dueLbl}`
      : prog.status === 'learning'
      ? `Learning (${prog.reps}/${learnTargetReps})`
      : 'Not Started';
  learnStatusBadge.className = prog.status === 'mastered' ? 'badge ready' : 'badge';
  learnMarkMasteredBtn.textContent = prog.status === 'mastered' ? 'Unmark Mastered' : 'Mark Mastered';

  const stage = getRepStage(prog.reps, learnTargetReps);
  learnStageBadge.className = `learn-stage-pill ${stage === 'guided' ? '' : stage}`;
  if (stage === 'guided') {
    learnStageBadge.textContent = 'STAGE 1 · GUIDED CHUNKS';
    learnStageHint.textContent = 'Watch the 3D demo, then follow the glowing moves on your cube.';
    learnPeekBtn.classList.add('hidden');
  } else if (stage === 'faded') {
    learnStageBadge.textContent = 'STAGE 2 · FADED RECALL';
    learnStageHint.textContent = 'First trigger shown — finish the rest from memory (Peek if stuck).';
    learnPeekBtn.classList.remove('hidden');
  } else {
    learnStageBadge.textContent = 'STAGE 3 · BLIND MASTERY';
    learnStageHint.textContent = 'Full algorithm hidden — recognize the case and execute cleanly from memory!';
    learnPeekBtn.classList.remove('hidden');
  }

  const capped = Math.min(prog.reps, learnTargetReps);
  learnRepDots.innerHTML = Array.from({ length: learnTargetReps }, (_, i) => {
    const cls = i < capped ? 'rep-dot done' : i === capped ? 'rep-dot current' : 'rep-dot';
    return `<span class="${cls}">${i < capped ? '✓' : i + 1}</span>`;
  }).join('');

  if (cur.alt) {
    learnAltBox.textContent = `Alternative (${handStyle}): ${cur.alt}`;
    learnAltBox.classList.toggle('hidden', stage === 'blind' && !learnPeekingNow);
  } else {
    learnAltBox.classList.add('hidden');
  }
}

function renderLearnScrambleBar() {
  const cur = getCurrentLearnCase();
  const hasPartner = Boolean(learnSetupPlan && learnSetupPlan.kind === 'partner' && learnSetupPlan.setupCase);
  learnSwitchPartnerBtn.classList.toggle('hidden', !hasPartner);
  if (hasPartner && learnSetupPlan?.setupCase) {
    learnSwitchPartnerBtn.textContent = `⇄ Switch to ${learnSetupPlan.setupCase.name}`;
  }

  if (!manualMode && learnPhase === 'EXECUTE') {
    if (learnSetupPlan?.kind === 'self' && learnSelfLoopGoal === 'TO_CASE') {
      learnSetupLabel.textContent = '♻ Self-Loop Mode — Zero Scramble Time!';
      learnScrambleBar.innerHTML = `<span class="mv done">♻ Self-Loop Active — Execute ${cur.name} now (Solved → Case, counts as a rep!)</span>`;
    } else if (learnSetupPlan?.kind === 'self') {
      learnSetupLabel.textContent = '♻ Self-Loop Mode — Case Ready';
      learnScrambleBar.innerHTML = `<span class="mv done">♻ Case Ready — Execute ${cur.name} back to Solved!</span>`;
    } else {
      learnSetupLabel.textContent = 'Case Ready — Execute Algorithm Below';
      learnScrambleBar.innerHTML = `<span class="mv done">Target Case Ready — Execute ${cur.name}!</span>`;
    }
    return;
  }

  // Smart Alg Setup (Partner Alg, Self-Loop Blind Setup, or Clean Inverse)
  if (learnSetupPlan && learnSetupTokens.length > 0) {
    if (learnSetupPlan.kind === 'self') {
      learnSetupLabel.textContent = `♻ Self-Loop Setup — Run ${cur.name} once to set up Blind Recall`;
    } else if (learnSetupPlan.kind === 'partner' && learnSetupPlan.setupCase) {
      learnSetupLabel.textContent = `⚡ Learn While Setting Up · ${learnSetupPlan.setupCase.name} (${learnSetupPlan.setupCase.stm} STM)`;
    } else {
      learnSetupLabel.textContent = '⚡ Clean F2L-Preserving Inverse Setup';
    }
    renderGuidedSetupTokens(learnScrambleBar, learnSetupTokens, learnSetupGuidedQueue, learnSetupHasSlice);
    return;
  }

  // Standard Kociemba Recovery Scramble (only when cube starts scrambled)
  learnSetupLabel.textContent = 'Kociemba Alignment Scramble (Next reps will use Smart Alg Setups)';
  if (learnScrambleQueue.length === 0) {
    learnScrambleBar.innerHTML = `<span class="mv">Computing short setup scramble...</span>`;
    return;
  }
  learnScrambleBar.innerHTML = learnScrambleQueue
    .map((item, idx) => {
      const cls = manualMode ? 'mv' : item.isRecovery ? 'mv recovery' : idx === 0 ? 'mv next' : 'mv';
      return `<span class="${cls}">${item.move}</span>`;
    })
    .join('');

  if (!manualMode) {
    const activeMv = learnScrambleBar.querySelector('.mv.recovery, .mv.next') as HTMLElement | null;
    if (activeMv && window.innerWidth <= 768) {
      activeMv.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }
}

function renderLearnAlgGuide() {
  const cur = getCurrentLearnCase();
  const prog = getCaseProgress(masteryMap, cur.id);
  const stage = getRepStage(prog.reps, learnTargetReps);
  const { chunks } = chunkAlgorithm(cur.hint);

  if (stage === 'blind' && !learnPeekingNow && learnDemoHighlightIdx < 0) {
    learnAlgGuide.innerHTML = `<div class="alg-blind-prompt">Blind Recall Active — Recognize the 3D case and execute from memory (or tap Peek).</div>`;
    return;
  }

  const headStep = learnGuidedQueue[0];
  const isLiveGuided = !manualMode && learnPhase === 'EXECUTE' && !learnHasSlice && stage === 'guided' && learnDemoHighlightIdx < 0;

  let htmlOut = '';
  if (isLiveGuided && headStep?.isRecovery) {
    htmlOut += `<div class="alg-chunk"><span class="alg-tok recovery">Undo: ${headStep.expectedMove}</span></div>`;
  }

  htmlOut += chunks
    .map((chunk, chunkIdx) => {
      const maskChunk = stage === 'faded' && chunkIdx > 0 && !learnPeekingNow && learnDemoHighlightIdx < 0;
      const inner = chunk.tokens
        .map((tok, tOffset) => {
          const absIdx = chunk.tokenIndices[tOffset];
          if (maskChunk) return `<span class="alg-tok masked">••</span>`;

          let cls = 'alg-tok';
          if (learnDemoHighlightIdx >= 0) {
            if (absIdx < learnDemoHighlightIdx) cls += ' done';
            else if (absIdx === learnDemoHighlightIdx) cls += ' active';
          } else if (isLiveGuided && headStep) {
            if (absIdx < headStep.tokenIndex) cls += ' done';
            else if (absIdx === headStep.tokenIndex) cls += ' active';
          }
          return `<span class="${cls}">${tok}</span>`;
        })
        .join('');
      return `<div class="alg-chunk ${chunk.isTrigger ? 'trigger' : ''}">${inner}</div>`;
    })
    .join('');

  learnAlgGuide.innerHTML = htmlOut;
}

async function loadLearnCase(forceKociemba = false) {
  const token = ++latestChainToken;
  if (learnAutoTimer) {
    clearTimeout(learnAutoTimer);
    learnAutoTimer = null;
  }
  cube3d.cancelReplay();
  learnDemoHighlightIdx = -1;
  learnPeekedThisRep = false;
  learnPeekingNow = false;
  learnSelfLoopGoal = 'TO_SOLVED';

  const cur = getCurrentLearnCase();
  const prog = getCaseProgress(masteryMap, cur.id);
  const stage = getRepStage(prog.reps, learnTargetReps);

  const plan = getSmartSetupPlan(learnMode, cur, handStyle, masteryMap);
  learnTargetHardware = targetHardwareFromUserAlg(cur.setup, orientation);
  learnStartDisplay = getOrientedFacelets(learnTargetHardware, orientation, false)[0];

  const builtExec = buildGuidedQueue(cur.hint);
  learnGuidedQueue = builtExec.queue;
  learnHasSlice = builtExec.hasSlice;

  cube3d.setDisplayMode(learnMode, 'FR');
  renderLearnCurriculumChrome();

  // Case 1: Physical cube is ALREADY in the exact target case pattern (e.g., after a Self-Loop rep!)
  if (!manualMode && !forceKociemba && matchesTargetPattern(hardwareFacelets, orientation, learnMode, plan.targetSig)) {
    learnSetupPlan = plan;
    learnSetupTokens = [];
    learnSetupGuidedQueue = [];
    learnSelfLoopGoal = 'TO_SOLVED';
    cube3d.setFacelets(getCurrentDisplayFacelets());
    enterLearnExecutePhase('TO_SOLVED');
    return;
  }

  // Case 2: Smart Alg-to-Alg Setup (Manual Mode OR cube is currently in a solved-goal state!)
  const cubeReadyForSmart =
    smartAlgSetup &&
    !forceKociemba &&
    (manualMode || isGoalSolvedForSetup(hardwareFacelets, orientation, learnMode));

  if (cubeReadyForSmart) {
    learnSetupPlan = plan;

    // Self-Loop during Guided/Faded stages on a Smart Cube: ZERO scramble! Every run counts as a rep!
    if (!manualMode && plan.kind === 'self' && stage !== 'blind') {
      learnSetupTokens = [];
      learnSetupGuidedQueue = [];
      learnSelfLoopGoal = 'TO_CASE';
      cube3d.setFacelets(getCurrentDisplayFacelets());
      enterLearnExecutePhase('TO_CASE');
      return;
    }

    // Partner Alg / Self-Loop Blind Setup / Clean Inverse
    learnSetupTokens = plan.alg.trim().split(/\s+/).filter(Boolean);
    const builtSetup = buildGuidedQueue(plan.alg);
    learnSetupGuidedQueue = builtSetup.queue;
    learnSetupHasSlice = builtSetup.hasSlice;
    learnScrambleQueue = [];

    if (manualMode) {
      cube3d.setFacelets(learnStartDisplay);
      learnPhase = 'EXECUTE';
      renderLearnScrambleBar();
      renderLearnAlgGuide();
      learnLiveFeedback.textContent =
        plan.kind === 'self'
          ? `Self-Loop! Repeat ${cur.name} continuously — each execution sets up the next rep.`
          : plan.kind === 'partner' && plan.setupCase
          ? `Run ${plan.setupCase.name} above to set up ${cur.name}, then execute ${cur.name}!`
          : `Apply the short setup above, then execute ${cur.name}.`;
      return;
    }

    learnPhase = 'SCRAMBLE';
    cube3d.setFacelets(getCurrentDisplayFacelets());
    renderLearnScrambleBar();
    renderLearnAlgGuide();
    learnLiveFeedback.textContent =
      plan.kind === 'partner' && plan.setupCase
        ? `Smart Setup: Execute ${plan.setupCase.name} above to set up ${cur.name} (0 wasted moves!).`
        : plan.kind === 'self'
        ? `Run ${cur.name} once to enter Blind Recall.`
        : `Execute the short F2L-preserving setup above.`;
    return;
  }

  // Case 3: Cube is currently scrambled — align once via Kociemba (subsequent reps use Smart Alg Setup)
  learnSetupPlan = null;
  learnSetupTokens = [];
  learnSetupGuidedQueue = [];
  learnPhase = 'SCRAMBLE';
  learnScrambleQueue = [];
  renderLearnScrambleBar();
  renderLearnAlgGuide();
  learnLiveFeedback.textContent = solverReady
    ? 'Aligning cube from scrambled state via Kociemba...'
    : 'Warming up Kociemba solver (~2s)...';

  const hwTransition = await requestChainedAlg(hardwareFacelets, learnTargetHardware);
  if (token !== latestChainToken || activePage !== 'learn') return;

  const displayTransition = remapAlgForOrientation(hwTransition, orientation);
  learnScrambleQueue = displayTransition
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((m) => ({ move: m }));

  cube3d.setFacelets(getCurrentDisplayFacelets());
  if (learnScrambleQueue.length === 0 && hardwareFacelets === learnTargetHardware) {
    enterLearnExecutePhase('TO_SOLVED');
  } else {
    const spec = ORIENTATION_SPECS[orientation];
    learnLiveFeedback.textContent = `Hold ${spec.topColor} Top & Green Front — after this rep, Smart Alg Setups take over!`;
    renderLearnScrambleBar();
  }
}

function enterLearnExecutePhase(selfGoal: 'TO_SOLVED' | 'TO_CASE' = 'TO_SOLVED') {
  learnPhase = 'EXECUTE';
  learnSelfLoopGoal = selfGoal;
  learnScrambleQueue = [];
  learnSetupTokens = [];
  learnSetupGuidedQueue = [];
  learnRepStartedAt = 0;
  learnPeekedThisRep = false;
  learnPeekingNow = false;
  const cur = getCurrentLearnCase();
  const built = buildGuidedQueue(cur.hint);
  learnGuidedQueue = built.queue;
  learnHasSlice = built.hasSlice;
  soundFX.playReady();
  triggerHaptic(20);
  renderLearnScrambleBar();
  renderLearnAlgGuide();
  learnLiveFeedback.textContent =
    selfGoal === 'TO_CASE'
      ? `Self-Loop active! Execute ${cur.name} now — no scramble needed.`
      : `Case ready! Execute ${cur.name} smoothly.`;
}

function completeLearnRep(execSec: number | null) {
  const cur = getCurrentLearnCase();
  const prev = getCaseProgress(masteryMap, cur.id);
  const wasMastered = prev.status === 'mastered';

  soundFX.playSolved();
  triggerHaptic([18, 35, 32]);

  if (learnPeekedThisRep) {
    if (wasMastered) {
      masteryMap[cur.id] = reviewCaseFSRS(prev, 'again', learnTargetReps, execSec);
      saveMasteryMap(masteryMap);
      renderEngagementBadges();
      renderLearnCurriculumChrome();
    }
    learnLiveFeedback.textContent = 'Solved with Peek — lapse logged. Repeat cleanly without peeking!';
    showToast('Peek used — try that rep cleanly without peeking');
    learnAutoTimer = window.setTimeout(() => {
      void loadLearnCase();
    }, 850);
    return;
  }

  // Case A: Already Mastered / Due Review -> FSRS stability update
  if (wasMastered) {
    const grade: ReviewGrade =
      execSec !== null && execSec <= 1.85 ? 'easy' : execSec !== null && execSec >= 4.2 ? 'hard' : 'good';
    const updated = reviewCaseFSRS(prev, grade, learnTargetReps, execSec);
    masteryMap[cur.id] = updated;
    saveMasteryMap(masteryMap);
    scheduleCloudPush();
    renderEngagementBadges();
    renderLearnCurriculumChrome();

    const nextDueLbl = formatDueLabel(updated);
    const timeTxt = execSec !== null ? ` (${execSec.toFixed(2)}s)` : '';
    showToast(`${cur.name} reviewed [${grade.toUpperCase()}]${timeTxt} · ${nextDueLbl}`, true);

    if (learnInDueQueue) {
      const remainingDue = getDueCasesForMode(masteryMap, learnMode, handStyle);
      if (remainingDue.length > 0) {
        learnLiveFeedback.textContent = `Cleared ${cur.name} (${nextDueLbl})! Loading next due case (${remainingDue.length} left)...`;
        const nextIdx = learnCaseList.findIndex((c) => c.id === remainingDue[0].id);
        learnAutoTimer = window.setTimeout(() => {
          if (nextIdx >= 0) learnCaseIndex = nextIdx;
          void loadLearnCase();
        }, 780);
      } else {
        learnInDueQueue = false;
        triggerCelebrationBurst();
        renderLearnCurriculumChrome();
        showToast(`All ${learnMode.toUpperCase()} due reviews cleared!`, true);
        learnLiveFeedback.textContent = `All due ${learnMode.toUpperCase()} reviews cleared! You can now unlock new algorithms.`;
      }
      return;
    }

    learnLiveFeedback.textContent = `Clean retention check${timeTxt} · ${nextDueLbl}.`;
    learnAutoTimer = window.setTimeout(() => {
      void loadLearnCase();
    }, 780);
    return;
  }

  // Case B: Initial Learning Reps (1..targetReps)
  const nextReps = prev.reps + 1;
  if (nextReps >= learnTargetReps) {
    const masteredProg = reviewCaseFSRS(
      { ...prev, reps: nextReps - 1 },
      'good',
      learnTargetReps,
      execSec
    );
    masteryMap[cur.id] = masteredProg;
    saveMasteryMap(masteryMap);
    scheduleCloudPush();
    renderEngagementBadges();
    renderLearnCurriculumChrome();
    triggerCelebrationBurst();
    showToast(`${cur.name} Mastered! First FSRS review scheduled in 1d.`, true);
    learnLiveFeedback.textContent = `Mastered ${cur.name}! First retention check is due tomorrow.`;
  } else {
    const nextBest =
      execSec !== null ? (prev.bestSec === null ? execSec : Math.min(prev.bestSec, execSec)) : prev.bestSec;
    masteryMap[cur.id] = {
      ...prev,
      status: 'learning',
      reps: nextReps,
      bestSec: nextBest,
      lastPracticed: Date.now(),
    };
    saveMasteryMap(masteryMap);
    scheduleCloudPush();
    renderLearnCurriculumChrome();

    const timeTxt = execSec !== null ? ` in ${execSec.toFixed(2)}s` : '';
    const isSelfLoop = learnSetupPlan?.kind === 'self';
    showToast(`Rep ${nextReps}/${learnTargetReps} complete${timeTxt}!`, true);
    learnLiveFeedback.textContent = isSelfLoop
      ? `Rep ${nextReps} clean${timeTxt}! Keep looping ${cur.name}...`
      : `Rep ${nextReps} clean${timeTxt}! Loading next smart setup...`;
    learnAutoTimer = window.setTimeout(() => {
      void loadLearnCase();
    }, isSelfLoop ? 520 : 800);
  }
}

function updateCustomAlgVerification() {
  const cur = getCurrentLearnCase();
  const canonical = CASE_BANK[learnMode].find((c) => c.id === cur.id) ?? cur;
  const res = validateAlgForCase(learnMode, canonical.setup, learnCustomInput.value);
  learnCustomVerify.textContent = res.reason;
  learnCustomVerify.classList.toggle('valid', res.valid);
  learnCustomVerify.classList.toggle('invalid', !res.valid && learnCustomInput.value.trim().length > 0);
  learnRecSaveBtn.disabled = !res.valid;
}

function handleLearnMove(displayMove: string, hardwareMove: string) {
  if (manualMode) return;
  hardwareFacelets = applyMove(hardwareFacelets, hardwareMove);
  cube3d.animateMove(displayMove, getCurrentDisplayFacelets());

  if (learnRecording) {
    learnRecordedMoves = pushCompressedMove(learnRecordedMoves, displayMove);
    learnCustomInput.value = learnRecordedMoves.join(' ');
    updateCustomAlgVerification();
    return;
  }

  if (learnPhase === 'SCRAMBLE') {
    // Smart Alg Setup tracking (Partner Alg / Self-Loop Blind Setup / Clean Inverse)
    if (learnSetupPlan && learnSetupTokens.length > 0) {
      if (!learnSetupHasSlice) {
        const adv = advanceGuidedQueue(learnSetupGuidedQueue, displayMove);
        learnSetupGuidedQueue = adv.nextQueue;
        if (adv.wasWrong) {
          soundFX.playWrongMove();
          triggerHaptic([24, 28, 24]);
          const recCount = learnSetupGuidedQueue.filter((q) => q.isRecovery).length;
          if (recCount >= 5 && solverReady) {
            learnLiveFeedback.textContent = 'Off-track during setup — recovering via Kociemba...';
            void loadLearnCase(true);
            return;
          }
        }
      }

      // Check exact target case pattern (instant Ready on final move!)
      if (matchesTargetPattern(hardwareFacelets, orientation, learnMode, learnSetupPlan.targetSig)) {
        enterLearnExecutePhase('TO_SOLVED');
        return;
      }
      renderLearnScrambleBar();
      return;
    }

    // Standard Kociemba scramble tracking
    const prevRec = learnScrambleQueue.filter((q) => q.isRecovery).length;
    learnScrambleQueue = advanceScrambleQueue(learnScrambleQueue, displayMove);
    const nextRec = learnScrambleQueue.filter((q) => q.isRecovery).length;
    if (nextRec > prevRec) {
      soundFX.playWrongMove();
      triggerHaptic([24, 28, 24]);
      if (nextRec >= 5 && solverReady) {
        void loadLearnCase(true);
        return;
      }
    }
    if (learnScrambleQueue.length === 0 || hardwareFacelets === learnTargetHardware) {
      enterLearnExecutePhase('TO_SOLVED');
    } else {
      renderLearnScrambleBar();
    }
    return;
  }

  if (learnPhase === 'EXECUTE') {
    if (learnRepStartedAt === 0) learnRepStartedAt = performance.now();

    const cur = getCurrentLearnCase();
    const prog = getCaseProgress(masteryMap, cur.id);
    const stage = getRepStage(prog.reps, learnTargetReps);

    if (stage === 'guided' && !learnHasSlice) {
      const adv = advanceGuidedQueue(learnGuidedQueue, displayMove);
      learnGuidedQueue = adv.nextQueue;
      if (adv.wasWrong) {
        soundFX.playWrongMove();
        triggerHaptic([22, 24, 22]);
      }
      renderLearnAlgGuide();
    }

    let repDone = false;
    if (learnSelfLoopGoal === 'TO_CASE' && learnSetupPlan) {
      repDone = matchesTargetPattern(hardwareFacelets, orientation, learnMode, learnSetupPlan.targetSig);
    } else {
      const allOrientations = getOrientedFacelets(hardwareFacelets, orientation, true);
      repDone = allOrientations.some((f) => checkGoal(f, learnMode, { strictAUF: false }));
    }

    if (repDone) {
      const execSec = Math.max(0.05, (performance.now() - learnRepStartedAt) / 1000);
      learnPhase = 'SCRAMBLE';
      completeLearnRep(execSec);
    }
  }
}

async function playLearnDemo(stepMs: number) {
  const cur = getCurrentLearnCase();
  const tokens = cur.hint.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return;
  learnPeekingNow = true;
  learnDemoHighlightIdx = 0;
  renderLearnAlgGuide();
  learnLiveFeedback.textContent = `Playing 3D demo (${stepMs >= 450 ? '0.5× slow' : '1× normal'}): ${cur.hint}`;

  await cube3d.replaySolve(
    learnStartDisplay,
    tokens,
    (idx) => {
      learnDemoHighlightIdx = idx;
      renderLearnAlgGuide();
    },
    stepMs
  );

  learnDemoHighlightIdx = -1;
  learnPeekingNow = false;
  renderLearnAlgGuide();
  if (manualMode) {
    cube3d.setFacelets(learnStartDisplay);
  }
}

function syncStatsTabs() {
  document.querySelectorAll<HTMLButtonElement>('#stats-mode-tabs button').forEach((b) => {
    b.classList.toggle('active', b.dataset.statsMode === statsMode);
  });
}

function renderStatsPage() {
  const kpi = computeModeKPIs(history, statsMode);
  kpiCount.textContent = String(kpi.count);
  kpiBest.textContent = fmtSec(kpi.best);
  kpiAo5.textContent = fmtSec(kpi.ao5);
  kpiAo12.textContent = fmtSec(kpi.ao12);
  kpiMean.textContent = fmtSec(kpi.mean);
  kpiTps.textContent = kpi.avgTps === null ? '—' : kpi.avgTps.toFixed(2);

  const modeRecords = history.filter((r) => r.mode === statsMode);
  trendChartMount.innerHTML = renderTrendChartSVG(modeRecords);

  if (statsMode === 'full') {
    const withSplits = modeRecords.filter((r) => r.cfopSplits && r.cfopSplits.length === 7);
    if (withSplits.length > 0) {
      const avgStages: CfopStageSplit[] = withSplits[0].cfopSplits!.map((tpl, idx) => {
        const n = withSplits.length;
        const totalSec = withSplits.reduce((a, r) => a + r.cfopSplits![idx].totalSec, 0) / n;
        const recogSec = withSplits.reduce((a, r) => a + r.cfopSplits![idx].recogSec, 0) / n;
        const execSec = withSplits.reduce((a, r) => a + r.cfopSplits![idx].execSec, 0) / n;
        const moves = Math.round(withSplits.reduce((a, r) => a + r.cfopSplits![idx].moves, 0) / n);
        return {
          key: tpl.key,
          label: tpl.label,
          totalSec,
          recogSec,
          execSec,
          moves,
          tps: totalSec > 0 ? moves / totalSec : 0,
        };
      });
      const avgRot = (
        withSplits.reduce((a, r) => a + (r.rotations ?? 0), 0) / withSplits.length
      ).toFixed(1);
      statsCfopSub.textContent = `Average across ${withSplits.length} smart-cube solves · Avg ${avgRot} y-rotations`;
      statsCfopMount.innerHTML = renderCfopBreakdownHTML(avgStages, false);
      statsCfopCard.classList.remove('hidden');
    } else {
      statsCfopCard.classList.add('hidden');
    }
  } else {
    statsCfopCard.classList.add('hidden');
  }

  // Average OLL->PLL Transition & Post-AUF Hesitation Analytics Card
  if (statsMode === 'll') {
    const withLl = modeRecords.filter((r) => Boolean(r.llSplit));
    if (withLl.length > 0) {
      const n = withLl.length;
      const nonSkips = withLl.filter((r) => !r.llSplit!.pllSkip);
      const avgSplit: LlTransitionSplit = {
        ollName: 'Avg OLL',
        pllName: 'Avg PLL',
        ollRecogSec: withLl.reduce((a, r) => a + r.llSplit!.ollRecogSec, 0) / n,
        ollExecSec: withLl.reduce((a, r) => a + r.llSplit!.ollExecSec, 0) / n,
        ollMoves: Math.round(withLl.reduce((a, r) => a + r.llSplit!.ollMoves, 0) / n),
        transitionMs: nonSkips.length
          ? Math.round(nonSkips.reduce((a, r) => a + r.llSplit!.transitionMs, 0) / nonSkips.length)
          : 0,
        pllExecSec: nonSkips.length
          ? nonSkips.reduce((a, r) => a + r.llSplit!.pllExecSec, 0) / nonSkips.length
          : 0,
        pllMoves: nonSkips.length
          ? Math.round(nonSkips.reduce((a, r) => a + r.llSplit!.pllMoves, 0) / nonSkips.length)
          : 0,
      };
      const withAuf = withLl.filter((r) => typeof r.llSplit!.aufMs === 'number');
      if (withAuf.length > 0) {
        avgSplit.aufMove = 'Avg';
        avgSplit.aufMs = Math.round(withAuf.reduce((a, r) => a + (r.llSplit!.aufMs ?? 0), 0) / withAuf.length);
      }
      statsLlTitle.textContent = 'Average OLL → PLL Transition Splits';
      statsLlSub.textContent = `Across ${n} smart-cube OLL→PLL runs`;
      statsLlMount.innerHTML = renderLlSplitHTML(avgSplit, false);
      statsLlCard.classList.remove('hidden');
    } else {
      statsLlCard.classList.add('hidden');
    }
  } else if (statsMode === 'pll' || statsMode === 'zbll') {
    const withAuf = modeRecords.filter((r) => typeof r.aufMs === 'number');
    if (withAuf.length > 0) {
      const avgAuf = Math.round(withAuf.reduce((a, r) => a + (r.aufMs ?? 0), 0) / withAuf.length);
      const fastCount = withAuf.filter((r) => (r.aufMs ?? 999) < 160).length;
      const fastPct = Math.round((fastCount / withAuf.length) * 100);
      const slowest = [...withAuf].sort((a, b) => (b.aufMs ?? 0) - (a.aufMs ?? 0))[0];
      const cls = avgAuf >= 300 ? 'bad' : avgAuf >= 160 ? 'warn' : 'good';
      statsLlTitle.textContent = `${statsMode.toUpperCase()} Post-AUF Hesitation Analytics`;
      statsLlSub.textContent = `Measured across ${withAuf.length} solves requiring a final U/U'/U2 AUF`;
      statsLlMount.innerHTML = `
        <div class="ll-grid">
          <div class="${cls}"><span>Avg Post-AUF</span><strong>${avgAuf}ms</strong></div>
          <div class="${fastPct >= 60 ? 'good' : 'warn'}"><span>Pre-Predicted (<160ms)</span><strong>${fastPct}%</strong></div>
          <div><span>Slowest AUF</span><strong>${slowest.aufMove ?? 'U'} · ${slowest.aufMs}ms</strong></div>
        </div>
      `;
      statsLlCard.classList.remove('hidden');
    } else {
      statsLlCard.classList.add('hidden');
    }
  } else {
    statsLlCard.classList.add('hidden');
  }

  if (modeRecords.length === 0) {
    historyList.innerHTML = `<p class="empty">Complete a ${statsMode.toUpperCase()} solve in the Train arena to populate analytics.</p>`;
    return;
  }

  historyList.innerHTML = modeRecords
    .slice(0, 60)
    .map((r) => {
      const isCrossLike = r.mode === 'cross' || r.mode === 'xcross';
      const isInspMode = isCrossLike || r.mode === 'full';
      const optMark = isCrossLike && r.targetDepth && r.moves.length > 0 && r.moves.length <= r.targetDepth ? ' ✓' : '';
      const rotMeta = typeof r.rotations === 'number' && (r.mode === 'full' || r.mode === 'f2l')
        ? ` · ${r.rotations} rot`
        : '';
      const preLine =
        r.moves.length === 0
          ? `Manual Timer Solve`
          : isInspMode
          ? `Insp ${r.preSec.toFixed(2)}s · ${r.moves.length}m HTM${optMark}${rotMeta} (${r.tps.toFixed(2)} TPS)`
          : `Recog ${r.preSec.toFixed(2)}s · Exec ${r.execSec.toFixed(2)}s · ${r.moves.length}m${rotMeta} (${r.tps.toFixed(2)} TPS)`;
      const refLabel = isCrossLike ? 'Optimal' : r.mode === 'full' ? 'Scramble' : 'Best';
      const pauseTag = r.pauses > 0 ? `<span class="pause-tag">${r.pauses} stall${r.pauses > 1 ? 's' : ''} >300ms</span>` : '';
      const rhythmTag = typeof r.rhythmScore === 'number' ? `<span class="rhythm-tag">♩ ${r.rhythmScore}%</span>` : '';
      const penBadge = r.inspPenalty ? `<span class="penalty-badge">${r.inspPenalty}</span>` : '';
      const aufTag =
        typeof r.aufMs === 'number' && r.aufMove
          ? `<span class="auf-pill">AUF ${r.aufMove} ${r.aufMs}ms</span>`
          : '';
      const compactBar =
        r.cfopSplits && r.cfopSplits.length > 0
          ? renderCfopBreakdownHTML(r.cfopSplits, true)
          : r.llSplit
          ? renderLlSplitHTML(r.llSplit, true)
          : r.moveSplits && r.moveSplits.length > 1
          ? renderSplitTimelineHTML(r.moveSplits, true)
          : '';
      const replayBtn =
        r.moves.length > 0
          ? `<button class="ghost sm" data-replay-id="${r.id}">▶ Replay 3D</button>`
          : '';

      return `
        <div class="history-item">
          <div class="history-top">
            <span>${r.caseName}</span>
            <span class="history-time">${r.headlineSec.toFixed(2)}s${penBadge}</span>
          </div>
          <div class="history-sub">${preLine}</div>
          ${r.moves.length > 0 ? `<div class="history-sub">You: ${r.moves.join(' ')}</div>` : ''}
          <div class="history-sub">${refLabel}: ${r.refAlg}</div>
          ${compactBar}
          <div class="history-actions">
            <span style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${pauseTag}${rhythmTag}${aufTag}</span>
            ${replayBtn}
          </div>
        </div>
      `;
    })
    .join('');
}

function renderSubsetBar() {
  const curMode = mode;
  if (mRecogLabel) {
    mRecogLabel.textContent = curMode === 'full' || curMode === 'cross' || curMode === 'xcross' ? 'Insp' : 'Recog';
  }

  if (curMode === 'full' || curMode === 'll') {
    xcrossBar.classList.add('hidden');
    subsetBar.classList.add('hidden');
    trainLearnBtn.classList.add('hidden');
    return;
  }

  if (curMode === 'cross' || curMode === 'xcross') {
    xcrossBar.classList.remove('hidden');
    subsetBar.classList.add('hidden');
    trainLearnBtn.classList.add('hidden');
    slotCtxGroup.classList.toggle('hidden', curMode === 'cross');
    const depth = getActiveDepth();
    document.querySelectorAll<HTMLButtonElement>('#depth-pills button').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.depth) === depth);
    });
    return;
  }

  xcrossBar.classList.add('hidden');
  subsetBar.classList.remove('hidden');
  trainLearnBtn.classList.remove('hidden');

  const dueCount = getDueCasesForMode(masteryMap, curMode, handStyle).length;
  subsetDueBtn.classList.toggle('hidden', dueCount === 0);
  subsetDueBtn.textContent = `Due (${dueCount})`;
  subsetDueBtn.classList.toggle('active-pill', activeDueOnly[curMode] && dueCount > 0);

  const learnedCount = getLearnedCasesForMode(curMode).length;
  subsetLearnedBtn.classList.remove('hidden');
  subsetLearnedBtn.textContent = `Learned (${learnedCount})`;
  subsetLearnedBtn.classList.toggle('active-pill', activeLearnedOnly[curMode] && !activeDueOnly[curMode] && learnedCount > 0);

  const preset = BEGINNER_PRESETS[curMode];
  if (preset) {
    subset2LookBtn.classList.remove('hidden');
    subset2LookBtn.textContent = preset.label;
    subset2LookBtn.classList.toggle('active-pill', active2LookPreset[curMode] && !activeLearnedOnly[curMode]);
  } else {
    subset2LookBtn.classList.add('hidden');
  }

  const groups = getGroupsForMode(curMode);
  const active = selectedSubsets[curMode];
  const pool = getFilteredPool(curMode);
  subsetLabel.textContent = `${curMode.toUpperCase()} Subsets`;
  activeCountBadge.textContent = `${pool.length} / ${CASE_BANK[curMode].length}`;

  subsetPills.innerHTML = groups
    .map(({ group, count }) => {
      const isActive =
        !activeDueOnly[curMode] && !activeLearnedOnly[curMode] && !active2LookPreset[curMode] && (active.size === 0 || active.has(group));
      return `<button data-group="${group}" class="${isActive ? 'active' : ''}">${group} (${count})</button>`;
    })
    .join('');
}

function renderReferenceBannerAndSlots() {
  const spec = ORIENTATION_SPECS[orientation];
  const frontSwatch = colorPalette === 'high-contrast' ? '#00d9b8' : spec.frontHex;
  refBanner.innerHTML = `
    <span class="ref-chip"><span class="swatch" style="background:${frontSwatch}"></span>Green F</span>
    <span class="ref-chip"><span class="swatch" style="background:${spec.topHex}"></span>${spec.topColor} U</span>
    <span class="ref-chip"><span class="swatch" style="background:${spec.bottomHex}"></span>${spec.bottomColor} D</span>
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

function requestFullScramble(): Promise<string> {
  return new Promise((resolve) => {
    const id = ++chainReqId;
    pendingFull.set(id, resolve);
    solverWorker.postMessage({ type: 'GEN_FULL', id });
  });
}

function requestExactCross(depth: number): Promise<{ depth: number; setupFromSolved: string; optimalSolutions: string[] }> {
  return new Promise((resolve) => {
    const id = ++chainReqId;
    pendingCross.set(id, resolve);
    solverWorker.postMessage({ type: 'GEN_CROSS', id, depth });
  });
}

function requestExactXCross(depth: number, slot: TargetSlotOption): Promise<{ slot: 'FR' | 'FL' | 'BR' | 'BL'; depth: number; setupFromSolved: string; optimalSolutions: string[] }> {
  return new Promise((resolve) => {
    const id = ++chainReqId;
    pendingXCross.set(id, resolve);
    solverWorker.postMessage({ type: 'GEN_XCROSS', id, depth, slot });
  });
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
    if (needsInitialChain) {
      needsInitialChain = false;
      if (activePage === 'learn') void loadLearnCase();
      else if (phase === 'SCRAMBLE') void rechainCurrentTarget();
    }
  } else if (msg.type === 'FULL_RESULT') {
    const cb = pendingFull.get(msg.id);
    if (cb) {
      pendingFull.delete(msg.id);
      cb(msg.targetFacelets);
    }
  } else if (msg.type === 'CROSS_RESULT') {
    const cb = pendingCross.get(msg.id);
    if (cb) {
      pendingCross.delete(msg.id);
      cb({ depth: msg.depth, setupFromSolved: msg.setupFromSolved, optimalSolutions: msg.optimalSolutions });
    }
  } else if (msg.type === 'XCROSS_RESULT') {
    const cb = pendingXCross.get(msg.id);
    if (cb) {
      pendingXCross.delete(msg.id);
      cb({ slot: msg.slot, depth: msg.depth, setupFromSolved: msg.setupFromSolved, optimalSolutions: msg.optimalSolutions });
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
  const isCrossLike = mode === 'full' || mode === 'cross' || mode === 'xcross';
  phasePill.textContent =
    manualMode && next === 'READY'
      ? 'MANUAL READY'
      : next === 'READY' && isCrossLike
      ? 'INSPECT'
      : next;
  phasePill.className = 'phase-pill';
  if (next === 'READY') phasePill.classList.add('ready');
  if (next === 'SOLVING' || next === 'SOLVED') phasePill.classList.add('solving');
  if (next !== 'READY') {
    timerDisplay.classList.remove('insp-warn', 'insp-danger');
  }
  syncManualUI();
  syncBlindAndMetronome();
}

function tickReady() {
  if (phase !== 'READY') return;
  if (manualMode && !wcaInspection) return;
  const elapsed = (performance.now() - readyAt) / 1000;
  mRecog.textContent = `${elapsed.toFixed(1)}s`;

  if (wcaInspection) {
    if (elapsed < 15) {
      const rem = Math.max(1, Math.ceil(15 - elapsed));
      timerDisplay.textContent = String(rem);
      timerDisplay.classList.toggle('insp-warn', elapsed >= 8 && elapsed < 12);
      timerDisplay.classList.toggle('insp-danger', elapsed >= 12);
    } else if (elapsed < 17) {
      timerDisplay.textContent = '+2';
      timerDisplay.classList.remove('insp-warn');
      timerDisplay.classList.add('insp-danger');
    } else {
      timerDisplay.textContent = 'DNF';
      timerDisplay.classList.remove('insp-warn');
      timerDisplay.classList.add('insp-danger');
    }

    if (elapsed >= 8 && inspCueStage < 1) {
      inspCueStage = 1;
      soundFX.playInspectionCue('8s');
      triggerHaptic(30);
    } else if (elapsed >= 12 && inspCueStage < 2) {
      inspCueStage = 2;
      soundFX.playInspectionCue('12s');
      triggerHaptic([25, 30, 25]);
    } else if (elapsed >= 15 && inspCueStage < 3) {
      inspCueStage = 3;
      soundFX.playInspectionCue('over');
      triggerHaptic([45, 35, 45]);
    }
  }

  rafId = requestAnimationFrame(tickReady);
}

function resetSolveTelemetry() {
  solveMoves = [];
  solveTurnSamples = [];
  inspCueStage = 0;
  timerDisplay.textContent = '0.00';
  timerDisplay.classList.remove('insp-warn', 'insp-danger');
  telemetryCard.classList.add('hidden');
  cfopCard.classList.add('hidden');
  llCard.classList.add('hidden');
  cfopTracker.reset();
  llTracker.reset();
  gyroRotTracker.reset();
  permDoneBeforeAuf = false;
  clearFlashWindow();
  mRecog.textContent = '—';
  mExec.textContent = '—';
  mMoves.textContent = '0';
  mTps.textContent = '—';
}

function enterReadyPhase(message: string) {
  cancelAnimationFrame(rafId);
  resetSolveTelemetry();
  scrambleQueue = [];
  trainSmartPlan = null;
  trainSmartTokens = [];
  trainSmartGuidedQueue = [];
  trainSmartSetupBar.classList.add('hidden');
  readyAt = performance.now();
  startDisplayFacelets = getCurrentDisplayFacelets();
  setPhase('READY');
  liveAlgEl.textContent = message;
  renderScrambleBar();
  soundFX.playReady();
  triggerHaptic(20);
  triggerFlashWindow();
  tickReady();
}

function renderScrambleBar() {
  if (!manualMode && (phase === 'READY' || phase === 'SOLVING' || phase === 'SOLVED')) {
    trainSmartSetupBar.classList.add('hidden');
    scrambleBar.innerHTML = `<span class="mv done">Scramble Ready — Solve ${mode.toUpperCase()}!</span>`;
    return;
  }

  // Smart Alg Setup in Train Mode (Self-Loop / Partner Alg / Clean Inverse)
  if (trainSmartPlan && trainSmartTokens.length > 0) {
    trainSmartSetupBar.classList.remove('hidden');
    trainSmartSetupBar.classList.toggle('self-loop', trainSmartPlan.kind === 'self');
    trainSmartSetupLabel.textContent =
      trainSmartPlan.kind === 'self'
        ? `♻ Smart Setup (Self-Loop): Execute ${trainSmartPlan.setupCase?.name ?? currentCaseName}`
        : trainSmartPlan.kind === 'partner' && trainSmartPlan.setupCase
        ? `⚡ Smart Setup via Partner Alg: ${trainSmartPlan.setupCase.name} (${trainSmartPlan.setupCase.stm} STM)`
        : `⚡ Clean F2L-Preserving Inverse Setup`;
    renderGuidedSetupTokens(scrambleBar, trainSmartTokens, trainSmartGuidedQueue, trainSmartHasSlice);
    return;
  }

  trainSmartSetupBar.classList.add('hidden');

  if (scrambleQueue.length === 0) {
    scrambleBar.innerHTML = `<span class="mv">Computing ~18-move scramble...</span>`;
    return;
  }
  scrambleBar.innerHTML = scrambleQueue
    .map((item, idx) => {
      const cls = manualMode ? 'mv' : item.isRecovery ? 'mv recovery' : idx === 0 ? 'mv next' : 'mv';
      return `<span class="${cls}">${item.move}</span>`;
    })
    .join('');

  if (!manualMode) {
    const activeMv = scrambleBar.querySelector('.mv.recovery, .mv.next') as HTMLElement | null;
    if (activeMv && window.innerWidth <= 768) {
      activeMv.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }
}

async function rechainCurrentTarget(forceKociemba = false) {
  const token = ++latestChainToken;
  if (autoNextTimer) {
    clearTimeout(autoNextTimer);
    autoNextTimer = null;
  }
  cancelAnimationFrame(rafId);
  resetSolveTelemetry();
  cube3d.cancelReplay();
  masteryLocked = false;
  diagnosticCard.classList.add('hidden');
  setPhase('SCRAMBLE');

  // Smart Alg-to-Alg Setup for OLL / PLL / ZBLS / ZBLL when cube is in a solved-goal state (or Manual Mode)
  const curMode = mode;
  if (
    !forceKociemba &&
    smartAlgSetup &&
    curMode !== 'full' &&
    curMode !== 'll' &&
    curMode !== 'cross' &&
    curMode !== 'xcross' &&
    currentTrainCase &&
    (manualMode || isGoalSolvedForSetup(hardwareFacelets, orientation, curMode))
  ) {
    const plan = getSmartSetupPlan(curMode, currentTrainCase, handStyle, masteryMap);
    trainSmartPlan = plan;
    trainSmartTokens = plan.alg.trim().split(/\s+/).filter(Boolean);
    const built = buildGuidedQueue(plan.alg);
    trainSmartGuidedQueue = built.queue;
    trainSmartHasSlice = built.hasSlice;
    scrambleQueue = [];

    if (manualMode) {
      const targetDisplay = getOrientedFacelets(targetHardwareFacelets, orientation, false)[0];
      startDisplayFacelets = targetDisplay;
      if (activePage === 'train') cube3d.setFacelets(targetDisplay);
      readyAt = performance.now();
      inspCueStage = 0;
      setPhase('READY');
      renderScrambleBar();
      triggerFlashWindow();
      if (wcaInspection) tickReady();
      liveAlgEl.textContent = 'Apply the smart algorithm setup above, then hold Spacebar or the pad below.';
      return;
    }

    if (matchesTargetPattern(hardwareFacelets, orientation, curMode, plan.targetSig)) {
      enterReadyPhase('Target reached! Make your first turn to start timer.');
      return;
    }

    renderScrambleBar();
    liveAlgEl.textContent =
      plan.kind === 'self'
        ? `Self-Loop: Execute ${currentCaseName} once to set it up cleanly!`
        : plan.kind === 'partner' && plan.setupCase
        ? `Smart Setup: Execute ${plan.setupCase.name} to set up ${currentCaseName} without breaking F2L.`
        : `Execute the clean inverse setup above.`;
    return;
  }

  // Standard Kociemba Transition Scramble
  trainSmartPlan = null;
  trainSmartTokens = [];
  trainSmartGuidedQueue = [];
  trainSmartSetupBar.classList.add('hidden');

  getOrientedFacelets(targetHardwareFacelets, orientation, false);

  scrambleQueue = [];
  renderScrambleBar();
  liveAlgEl.textContent = solverReady
    ? 'Computing short ~18-move scramble...'
    : 'Warming up Kociemba solver (~2s) for a ~18-move scramble...';

  const fromState = manualMode ? SOLVED_FACELETS : hardwareFacelets;
  const hwTransition = await requestChainedAlg(fromState, targetHardwareFacelets);
  if (token !== latestChainToken) return;
  const displayTransitionAlg = remapAlgForOrientation(hwTransition, orientation);

  scrambleQueue = displayTransitionAlg
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((m) => ({ move: m }));

  if (manualMode) {
    const targetDisplay = getOrientedFacelets(targetHardwareFacelets, orientation, false)[0];
    startDisplayFacelets = targetDisplay;
    if (activePage === 'train') cube3d.setFacelets(targetDisplay);
    readyAt = performance.now();
    inspCueStage = 0;
    setPhase('READY');
    renderScrambleBar();
    triggerFlashWindow();
    if (wcaInspection) tickReady();
    liveAlgEl.textContent = 'Scramble your cube using the moves above, then hold Spacebar or the pad below.';
    return;
  }

  if (scrambleQueue.length === 0 && hardwareFacelets === targetHardwareFacelets) {
    enterReadyPhase('Target reached! Make your first turn to start timer.');
  } else {
    const spec = ORIENTATION_SPECS[orientation];
    liveAlgEl.textContent =
      hardwareFacelets === SOLVED_FACELETS
        ? `Hold ${spec.topColor} Top & Green Front, then follow the highlighted moves.`
        : `Chained from current state — hold ${spec.topColor} Top & Green Front.`;
    renderScrambleBar();
  }
}

async function prepareNextCase(forcedCase?: TrainerCase) {
  if (autoNextTimer) {
    clearTimeout(autoNextTimer);
    autoNextTimer = null;
  }
  cancelAnimationFrame(rafId);
  cube3d.cancelReplay();
  masteryLocked = false;
  diagnosticCard.classList.add('hidden');

  const spec = ORIENTATION_SPECS[orientation];
  let groupLabel = '';
  currentAlt = '';
  currentHintMeta = '';
  currentOptimalSolutions = [];
  currentTrainCase = null;

  if (mode === 'full') {
    caseNameEl.textContent = 'Generating WCA 3×3 Scramble...';
    targetHardwareFacelets = await requestFullScramble();
    currentSetupFromSolved = '';
    currentCaseId = 'full-3x3';
    currentCaseName = 'Full 3×3 CFOP Solve';
    currentHint = 'Auto-tracks Cross → F2L 1–4 → OLL → PLL + y-rotations';
    groupLabel = `3×3 FULL CFOP · ${colorNeutral ? 'COLOR NEUTRAL' : spec.bottomColor.toUpperCase() + ' CROSS'}`;
  } else if (mode === 'll') {
    const ollPool = CASE_BANK.oll.map((c) => getStyledCase(c, handStyle));
    const pllPool = CASE_BANK.pll.map((c) => getStyledCase(c, handStyle));
    const pickedOll = pickSmartCase(ollPool, history, currentCaseId, smartSRS, masteryMap);
    const pickedPll = pllPool[Math.floor(Math.random() * pllPool.length)];
    const preAuf = ['', 'U', "U'", 'U2'][Math.floor(Math.random() * 4)];
    currentSetupFromSolved = preAuf
      ? `${pickedPll.setup} ${pickedOll.setup} ${preAuf}`
      : `${pickedPll.setup} ${pickedOll.setup}`;
    currentLlOllName = pickedOll.name;
    currentLlPllName = pickedPll.name;
    currentCaseId = `ll-${pickedOll.id}-${pickedPll.id}`;
    currentCaseName = `${pickedOll.name} → ${pickedPll.name}`;
    currentHint = `${pickedOll.hint}   →   ${pickedPll.hint}`;
    currentHintMeta = `Strict AUF Mandatory · ${handStyle}`;
    groupLabel = 'OLL → PLL TRANSITION CHAIN';
  } else if (mode === 'cross') {
    caseNameEl.textContent = `Finding exact ${crossDepth}-move Cross...`;
    const gen = await requestExactCross(crossDepth);
    currentSetupFromSolved = gen.setupFromSolved;
    currentOptimalSolutions = gen.optimalSolutions;
    currentCaseId = `cross-${gen.depth}`;
    currentCaseName = `Cross (${gen.depth}m Exact)`;
    currentHint = gen.optimalSolutions[0] ?? '';
    currentAlt = gen.optimalSolutions.slice(1).join('  |  ');
    groupLabel = `CROSS · EXACT ${gen.depth} MOVES · ${spec.bottomColor.toUpperCase()} CROSS`;
  } else if (mode === 'xcross') {
    caseNameEl.textContent = `Finding exact ${xcrossDepth}-move XCross...`;
    const gen = await requestExactXCross(xcrossDepth, targetSlot);
    currentSetupFromSolved = gen.setupFromSolved;
    currentOptimalSolutions = gen.optimalSolutions;
    const slotTag =
      targetSlot === 'ANY'
        ? `Any/${gen.slot} (${spec.slotPairs[gen.slot]})`
        : `${gen.slot} (${spec.slotPairs[gen.slot]})`;
    currentCaseId = `xc-${gen.depth}-${gen.slot}`;
    currentCaseName = `XCross (${gen.depth}m · ${slotTag})`;
    currentHint = gen.optimalSolutions[0] ?? '';
    currentAlt = gen.optimalSolutions.slice(1).join('  |  ');
    groupLabel = `XCROSS · EXACT ${gen.depth} MOVES · ${spec.bottomColor.toUpperCase()} CROSS`;
  } else {
    const pool = getFilteredPool(mode);
    const picked = forcedCase
      ? getStyledCase(forcedCase, handStyle)
      : pickSmartCase(pool, history, currentCaseId, smartSRS, masteryMap);
    currentTrainCase = picked;
    const preAuf = mode === 'zbls' || mode === 'f2l' ? '' : ['', 'U', "U'", 'U2'][Math.floor(Math.random() * 4)];
    currentSetupFromSolved = preAuf ? `${picked.setup} ${preAuf}` : picked.setup;
    currentCaseId = picked.id;
    currentCaseName = picked.name;
    currentHint = picked.hint;
    currentAlt = picked.alt || '';
    currentHintMeta = `${handStyle} Smoothness ${picked.smoothness}/100 · ${picked.stm} STM`;
    groupLabel = `${mode.toUpperCase()} · ${picked.group}`;
  }

  if (mode !== 'full') {
    targetHardwareFacelets = targetHardwareFromUserAlg(currentSetupFromSolved, orientation);
  }

  caseGroupEl.textContent = groupLabel;
  caseNameEl.textContent = currentCaseName;
  const isCrossLike = mode === 'cross' || mode === 'xcross';
  const refPrefix = mode === 'full' ? 'Info:' : isCrossLike ? 'Optimal:' : `Best (${handStyle}):`;
  hintBar.innerHTML = `
    <div><strong>${refPrefix}</strong> ${currentHint}${currentHintMeta ? `<span class="ergo-badge">${currentHintMeta}</span>` : ''}</div>
    ${currentAlt ? `<div class="alt-line"><strong>Alt:</strong> ${currentAlt}</div>` : ''}
  `;
  hintBar.classList.add('hidden');

  document.querySelectorAll<HTMLButtonElement>('#mode-tabs button').forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === mode);
  });
  renderSubsetBar();
  renderReferenceBannerAndSlots();
  if (activePage !== 'learn') {
    cube3d.setDisplayMode(mode, targetSlot);
    if (!manualMode) cube3d.setFacelets(getCurrentDisplayFacelets());
  }

  resetSolveTelemetry();
  await rechainCurrentTarget();
}

function tickTimer() {
  if (phase !== 'SOLVING') return;
  const elapsed = (performance.now() - firstMoveAt) / 1000;
  timerDisplay.textContent = elapsed.toFixed(2);
  rafId = requestAnimationFrame(tickTimer);
}



function recordAndCelebrate(record: SolveRecord) {
  const prevBest = computeModeKPIs(history, record.mode).best;
  const isNewPB = prevBest !== null && record.headlineSec < prevBest;
  const isCrossLike = record.mode === 'cross' || record.mode === 'xcross';
  const isOptimal =
    isCrossLike && record.moves.length > 0 && record.targetDepth !== undefined && record.moves.length <= record.targetDepth;

  const earnedXp = calculateSolveXp(record);
  const prevToday = computeEngagement(history).todayCount;
  history.unshift(record);
  saveHistory(history);
  scheduleCloudPush();
  const nextEng = renderEngagementBadges();

  if (isNewPB) {
    triggerCelebrationBurst();
    showToast(`New ${record.mode.toUpperCase()} PB: ${record.headlineSec.toFixed(2)}s (+${earnedXp} XP)`, true);
  } else if (prevToday < dailyGoal && nextEng.todayCount >= dailyGoal) {
    triggerCelebrationBurst();
    showToast(`Daily Goal Complete (${dailyGoal} reps)!`, true);
  } else if (isOptimal) {
    showToast(`Optimal ${record.moves.length}-move ${record.mode.toUpperCase()}! (+${earnedXp} XP)`, true);
  }
}

// Manual Stackmat Timer Controls
function beginManualHold() {
  if (!manualMode || activePage !== 'train') return;
  if (phase === 'SOLVING') {
    stopManualSolve();
    return;
  }
  if (performance.now() - manualJustStoppedAt < 400) return;
  if (manualHoldTimer !== null || manualArmed) return;

  manualPadBtn.className = 'manual-pad holding';
  manualPadBtn.textContent = 'Keep Holding...';
  manualHoldTimer = window.setTimeout(() => {
    manualHoldTimer = null;
    manualArmed = true;
    manualPadBtn.className = 'manual-pad armed';
    manualPadBtn.textContent = 'READY — Release to Start!';
    triggerHaptic(18);
  }, 250);
}

function releaseManualHold() {
  if (!manualMode || activePage !== 'train') return;
  if (manualHoldTimer !== null) {
    clearTimeout(manualHoldTimer);
    manualHoldTimer = null;
    manualPadBtn.className = 'manual-pad';
    manualPadBtn.textContent = 'Hold Spacebar or Press & Hold Here to Start';
    return;
  }
  if (manualArmed) {
    cancelAnimationFrame(rafId);
    manualArmed = false;
    firstMoveAt = performance.now();
    const preSec = (firstMoveAt - readyAt) / 1000;
    if (wcaInspection) mRecog.textContent = `${preSec.toFixed(2)}s`;
    setPhase('SOLVING');
    liveAlgEl.textContent = blindExecute
      ? 'Blind Execute active — trust your inspection plan...'
      : 'Timing... tap pad or press any key to stop.';
    tickTimer();
  }
}

function stopManualSolve() {
  if (phase !== 'SOLVING') return;
  cancelAnimationFrame(rafId);
  const execSec = Math.max(0.01, (performance.now() - firstMoveAt) / 1000);
  manualJustStoppedAt = performance.now();

  timerDisplay.textContent = execSec.toFixed(2);
  mExec.textContent = `${execSec.toFixed(2)}s`;
  mMoves.textContent = '—';
  mTps.textContent = '—';
  setPhase('SOLVED');
  soundFX.playSolved();
  triggerHaptic([18, 35, 32]);

  const isCrossLike = mode === 'cross' || mode === 'xcross';
  recordAndCelebrate({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ts: Date.now(),
    mode,
    caseId: currentCaseId,
    caseName: currentCaseName,
    preSec: 0,
    execSec,
    headlineSec: execSec,
    moves: [],
    tps: 0,
    pauses: 0,
    refAlg: currentHint,
    targetDepth: isCrossLike ? getActiveDepth() : undefined,
    startDisplayFacelets,
  });

  hintBar.classList.remove('hidden');
  liveAlgEl.textContent = `Finished in ${execSec.toFixed(2)}s — click Next or hold again to continue.`;
  if (autoChain) {
    autoNextTimer = window.setTimeout(() => {
      void prepareNextCase();
    }, 1800);
  }
}

function handleMove(displayMove: string, hardwareMove: string, rawPacket?: MovePacket) {
  if (manualMode) return;
  hardwareFacelets = applyMove(hardwareFacelets, hardwareMove);
  cube3d.animateMove(displayMove, getCurrentDisplayFacelets());

  if (phase === 'SCRAMBLE') {
    const curMode = mode;
    if (trainSmartPlan && curMode !== 'full' && curMode !== 'll' && curMode !== 'cross' && curMode !== 'xcross') {
      if (!trainSmartHasSlice) {
        const adv = advanceGuidedQueue(trainSmartGuidedQueue, displayMove);
        trainSmartGuidedQueue = adv.nextQueue;
        if (adv.wasWrong) {
          soundFX.playWrongMove();
          triggerHaptic([24, 28, 24]);
          const recCount = trainSmartGuidedQueue.filter((q) => q.isRecovery).length;
          if (recCount >= 5 && solverReady) {
            liveAlgEl.textContent = 'Off-track during smart setup — switching to Kociemba recovery...';
            void rechainCurrentTarget(true);
            return;
          }
        }
      }

      if (matchesTargetPattern(hardwareFacelets, orientation, curMode, trainSmartPlan.targetSig)) {
        enterReadyPhase('Target reached! Make your first turn to start timer.');
        return;
      }
      renderScrambleBar();
      return;
    }

    const prevRecovery = scrambleQueue.filter((q) => q.isRecovery).length;
    scrambleQueue = advanceScrambleQueue(scrambleQueue, displayMove);
    const nextRecovery = scrambleQueue.filter((q) => q.isRecovery).length;

    if (nextRecovery > prevRecovery) {
      soundFX.playWrongMove();
      triggerHaptic([24, 28, 24]);
      if (nextRecovery >= 5 && solverReady) {
        liveAlgEl.textContent = 'Off-track detected — auto-computing shorter path...';
        void rechainCurrentTarget(true);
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
    if (mode === 'full') cfopTracker.start(firstMoveAt);
    if (mode === 'll') llTracker.start(readyAt, firstMoveAt, currentLlOllName, currentLlPllName);
    if (mode === 'full' || mode === 'f2l') gyroRotTracker.start();
    setPhase('SOLVING');
    tickTimer();
  }

  if (phase === 'SOLVING') {
    solveMoves = pushCompressedMove(solveMoves, displayMove);
    solveTurnSamples.push({ displayMove, localTs: now, packet: rawPacket });

    mMoves.textContent = String(solveMoves.length);
    liveAlgEl.textContent = blindExecute
      ? 'Blind Execute active — trust your inspection plan...'
      : solveMoves.join(' ');

    if (mode === 'full') {
      cfopTracker.onTurn(hardwareFacelets, orientation, colorNeutral, displayMove, now);
    }
    if (mode === 'll') {
      llTracker.onTurn(hardwareFacelets, orientation, displayMove, now);
    }

    const isCrossLike = mode === 'cross' || mode === 'xcross';
    const isInspMode = isCrossLike || mode === 'full';
    const candidates = getOrientedFacelets(hardwareFacelets, orientation, isCrossLike ? colorNeutral : true);

    // Detect exact moment permutation finishes prior to a mandatory Post-AUF turn (PLL / ZBLL / OLL->PLL)
    if (!permDoneBeforeAuf && (mode === 'pll' || mode === 'zbll' || mode === 'll')) {
      const checkMode = mode === 'll' ? 'pll' : mode;
      const permOnly = candidates.some((f) => checkGoal(f, checkMode, { strictAUF: false }));
      const permAndAuf = candidates.some((f) => checkGoal(f, checkMode, { strictAUF: true }));
      if (permOnly && !permAndAuf) {
        permDoneBeforeAuf = true;
      }
    }

    const solved = candidates.some((f) => checkGoal(f, mode, { targetSlot, strictAUF }));

    if (solved) {
      cancelAnimationFrame(rafId);
      const preSec = (firstMoveAt - readyAt) / 1000;
      const fallbackExec = (now - firstMoveAt) / 1000;
      clearFlashWindow();
      const tel = computeSolveTelemetry(
        solveTurnSamples,
        fallbackExec,
        metronomeEnabled ? metronomeBpm : undefined,
        permDoneBeforeAuf
      );
      const execSec = tel.execSec;
      const tps = execSec > 0 ? solveMoves.length / execSec : 0;
      const activeDepth = getActiveDepth();
      const inspPenalty: '+2' | 'DNF' | undefined = wcaInspection
        ? preSec >= 17
          ? 'DNF'
          : preSec >= 15
          ? '+2'
          : undefined
        : undefined;
      const headlineSec = isInspMode ? execSec : preSec + execSec;
      const rotations = mode === 'full' || mode === 'f2l' ? gyroRotTracker.stop() : undefined;
      let cfopSplits: CfopStageSplit[] | undefined;
      let llSplit: LlTransitionSplit | undefined;

      timerDisplay.textContent = inspPenalty ? `${execSec.toFixed(2)} (${inspPenalty})` : execSec.toFixed(2);
      mExec.textContent = `${execSec.toFixed(2)}s`;
      mTps.textContent = tps.toFixed(2);
      liveAlgEl.textContent = solveMoves.join(' ');
      setPhase('SOLVED');
      soundFX.playSolved();
      triggerHaptic([18, 35, 32]);

      if (mode === 'full') {
        const cfop = cfopTracker.finalize(rotations ?? 0);
        cfopSplits = cfop.stages;
        lastBottleneckMode = cfop.bottleneckMode;
        cfopRotPill.textContent =
          cfop.rotations === 0 ? '0 y-rotations ✓' : `${cfop.rotations} y-rotation${cfop.rotations > 1 ? 's' : ''}`;
        cfopRotPill.classList.toggle('warn', cfop.rotations > 3);
        cfopBottleneckLine.textContent = `Biggest Bottleneck: ${cfop.bottleneckLabel} — ${cfop.bottleneckDetail}`;
        cfopDrillBtn.textContent = `Drill ${cfop.bottleneckLabel} →`;
        cfopBreakdownMount.innerHTML = renderCfopBreakdownHTML(cfop.stages, false);
        cfopCard.classList.remove('hidden');
      }

      if (mode === 'll') {
        llSplit = llTracker.finalize(now);
        llCasePill.textContent = `${llSplit.ollName} → ${llSplit.pllName}`;
        llAdviceLine.textContent = getLlAdvice(llSplit);
        llBreakdownMount.innerHTML = renderLlSplitHTML(llSplit, false);
        llCard.classList.remove('hidden');
      }

      // Display live Move-by-Move Split Timeline & Regrip Diagnostics
      const summaryParts = [tel.bottleneckText];
      if (tel.aufMove && typeof tel.aufMs === 'number') {
        summaryParts.unshift(`Post-AUF ${tel.aufMove}: ${tel.aufMs}ms`);
      }
      if (mode === 'f2l' && typeof rotations === 'number') {
        summaryParts.unshift(rotations === 0 ? 'Rotationless ✓' : `${rotations} y-rot`);
      }
      if (tel.rhythmScore !== null) summaryParts.unshift(`Rhythm ${tel.rhythmScore}% @ ${metronomeBpm} BPM`);
      if (inspPenalty) summaryParts.unshift(`WCA ${inspPenalty}`);
      telemetrySummary.textContent = summaryParts.join(' · ');
      telemetryTimeline.innerHTML = renderSplitTimelineHTML(tel.splits, false);
      telemetryCard.classList.remove('hidden');

      // Auto-update FSRS spaced repetition schedule if this Train alg is already mastered
      if (!isInspMode && masteryMap[currentCaseId]?.status === 'mastered') {
        const grade: ReviewGrade =
          tel.pauses >= 2 || preSec > 4.0
            ? 'hard'
            : tel.pauses === 0 && preSec <= 1.6
            ? 'easy'
            : 'good';
        masteryMap[currentCaseId] = reviewCaseFSRS(
          getCaseProgress(masteryMap, currentCaseId),
          grade,
          learnTargetReps,
          execSec
        );
        saveMasteryMap(masteryMap);
      }

      recordAndCelebrate({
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
        pauses: tel.pauses,
        refAlg: mode === 'full' ? `${solveMoves.length}m CFOP` : currentHint,
        targetDepth: isCrossLike ? activeDepth : undefined,
        startDisplayFacelets,
        moveSplits: tel.splits,
        rhythmScore: tel.rhythmScore,
        inspPenalty,
        cfopSplits,
        rotations,
        aufMove: tel.aufMove,
        aufMs: tel.aufMs,
        llSplit,
      });

      if (isCrossLike && solveMoves.length > activeDepth) {
        masteryLocked = true;
        diagTitle.textContent = `You took ${solveMoves.length} moves on an exact ${activeDepth}-move ${mode.toUpperCase()}`;
        diagYourSolve.textContent = `Your solve (${solveMoves.length}m): ${solveMoves.join(' ')}`;
        const opts = currentOptimalSolutions.length > 0 ? currentOptimalSolutions : [currentHint];
        diagOptList.innerHTML = opts
          .map(
            (alg, idx) => `
              <div class="diag-opt-row">
                <span class="diag-opt-alg">Optimal #${idx + 1} (${activeDepth}m): ${alg}</span>
                <button class="accent sm" data-watch-opt="${alg}">▶ Watch 3D</button>
              </div>
            `
          )
          .join('');
        diagnosticCard.classList.remove('hidden');
        liveAlgEl.textContent = 'Review the optimal solution(s) above, then retry this exact scramble.';
        showToast(`Sub-optimal (${solveMoves.length}m vs ${activeDepth}m) — Retry required`);
      } else if (autoChain) {
        liveAlgEl.textContent = 'Solved! Chaining next setup...';
        autoNextTimer = window.setTimeout(() => {
          void prepareNextCase();
        }, 950);
      }
    }
  }
}

function onCubeEvent(event: UnifiedCubeEvent) {
  if (event.type === 'MOVE') {
    const displayMove = remapMoveForOrientation(event.move, orientation);
    if (activePage === 'learn') {
      handleLearnMove(displayMove, event.move);
    } else {
      handleMove(displayMove, event.move, event);
    }
  } else if (event.type === 'GYRO') {
    cube3d.applyGyroQuaternion(event.quaternion);
    if (activePage === 'train' && phase === 'SOLVING') {
      gyroRotTracker.feed(event.quaternion);
    }
  } else if (event.type === 'FACELETS') {
    if (performance.now() < resetIgnoreUntil) return;
    const changed = event.facelets !== hardwareFacelets;
    if (!changed && !needsInitialChain) return;

    hardwareFacelets = event.facelets;
    if (!manualMode) cube3d.setFacelets(getCurrentDisplayFacelets());

    if (needsInitialChain && !manualMode) {
      needsInitialChain = false;
      if (activePage === 'learn') void loadLearnCase();
      else if (phase === 'SCRAMBLE') void rechainCurrentTarget();
    }
  } else if (event.type === 'BATTERY') {
    batteryBadge.textContent = `${event.batteryLevel}%`;
  } else if (event.type === 'DISCONNECT') {
    setDisconnectedUI('Offline');
  }
}

async function toggleBluetoothConnection() {
  if (!isWebBluetoothSupported()) {
    btNotice.classList.remove('hidden');
    showToast('Web Bluetooth requires Chrome/Edge (Desktop/Android) or Bluefy (iOS)');
    return;
  }

  if (conn) {
    try {
      updateConnectButtons(true, 'Disconnecting...');
      connectBtn.disabled = true;
      await conn.disconnect();
    } catch (err) {
      console.error('Disconnect failed:', err);
    } finally {
      setDisconnectedUI('Offline');
    }
    return;
  }

  try {
    connectBtn.disabled = true;
    btStatus.textContent = 'Pairing...';
    const mac = macInput.value.trim();
    if (manualMode) {
      manualMode = false;
      syncManualUI();
    }
    persistSettings();
    needsInitialChain = true;
    conn = await connectSmartCubeAny(onCubeEvent, mac);
    btDot.classList.add('connected');
    btStatus.textContent = conn.deviceName || 'Connected';
    updateConnectButtons(true);
    syncWakeLock(true);
    showToast('Smart cube connected!', true);
  } catch (err) {
    console.error(err);
    setDisconnectedUI('Offline');
    showToast('Connection canceled or failed');
  }
}

async function resetHardwareToSolved() {
  resetIgnoreUntil = performance.now() + 1500;
  needsInitialChain = false;
  hardwareFacelets = SOLVED_FACELETS;
  cube3d.cancelReplay();
  if (!manualMode) cube3d.setFacelets(getCurrentDisplayFacelets());

  if (conn) {
    await conn.resetToSolved();
  }
  showToast('Cube synced to solved');
  if (activePage === 'learn') await loadLearnCase();
  else await rechainCurrentTarget();
}

function hydrateControlsFromSettings() {
  macInput.value = settings.mac;
  orientationSelect.value = orientation;
  dailyGoalSelect.value = String(dailyGoal);
  handStyleSelect.value = handStyle;
  paletteSelect.value = colorPalette;
  cube3d.setColorPalette(colorPalette);

  gyroToggle.checked = settings.gyro;
  cube3d.setGyroEnabled(settings.gyro);
  smartSetupToggle.checked = smartAlgSetup;
  autoNextToggle.checked = autoChain;
  srsToggle.checked = smartSRS;
  dueGateToggle.checked = strictDueGate;
  soundToggle.checked = soundFX.enabled;
  cnToggle.checked = colorNeutral;
  aufToggle.checked = strictAUF;
  simToggle.checked = showSim;
  simDrawer.classList.toggle('hidden', !showSim);
  syncManualUI();

  document.querySelectorAll<HTMLButtonElement>('#slot-pills button').forEach((b) => {
    b.classList.toggle('active', b.dataset.slot === targetSlot);
  });
}

// Navigation Listeners
document.getElementById('nav-links')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-page]') as HTMLButtonElement | null;
  if (btn) navigateTo(btn.dataset.page as PageId);
});

document.getElementById('mobile-bottom-nav')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-page]') as HTMLButtonElement | null;
  if (btn) navigateTo(btn.dataset.page as PageId);
});

document.getElementById('exit-zen-fab')!.addEventListener('click', () => {
  document.body.classList.remove('zen-mode');
  requestAnimationFrame(() => cube3d.refreshSize());
});

document.getElementById('nav-brand')!.addEventListener('click', (e) => {
  e.preventDefault();
  navigateTo('home');
});

document.querySelectorAll<HTMLElement>('[data-jump]').forEach((el) => {
  el.addEventListener('click', () => navigateTo(el.dataset.jump as PageId));
});

document.getElementById('home-continue-btn')!.addEventListener('click', () => navigateTo('train'));
document.getElementById('train-settings-btn')!.addEventListener('click', () => navigateTo('settings'));

document.getElementById('home-learn-pills')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-open-learn]');
  if (btn) openLearnDojo(btn.dataset.openLearn as AlgMode);
});

document.getElementById('lib-open-dojo-btn')!.addEventListener('click', () => openLearnDojo(libMode));

trainLearnBtn.addEventListener('click', () => {
  if (mode === 'full' || mode === 'll' || mode === 'cross' || mode === 'xcross') return;
  openLearnDojo(mode, currentCaseId);
});

cfopDrillBtn.addEventListener('click', () => {
  mode = lastBottleneckMode;
  persistSettings();
  void prepareNextCase();
  showToast(`Switched to ${mode.toUpperCase()} to attack your bottleneck!`, true);
});

document.getElementById('bt-notice-manual-btn')!.addEventListener('click', () => {
  manualMode = true;
  persistSettings();
  syncManualUI();
  btNotice.classList.add('hidden');
  navigateTo('train');
  void prepareNextCase();
  showToast('Manual Timer Mode enabled', true);
});
document.getElementById('bt-notice-close-btn')!.addEventListener('click', () => btNotice.classList.add('hidden'));

document.getElementById('home-bento-grid')!.addEventListener('click', (e) => {
  const card = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-launch-mode]');
  if (!card) return;
  mode = card.dataset.launchMode as TrainerMode;
  persistSettings();
  navigateTo('train');
  void prepareNextCase();
});

// Learn Dojo Listeners
document.getElementById('learn-mode-tabs')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-learn-mode]') as HTMLButtonElement | null;
  if (!btn) return;
  openLearnDojo(btn.dataset.learnMode as AlgMode);
});

learnRepsTargetSelect.addEventListener('change', () => {
  learnTargetReps = Number(learnRepsTargetSelect.value);
  renderLearnCurriculumChrome();
  renderLearnAlgGuide();
});

learnCaseSelect.addEventListener('change', () => {
  learnCaseIndex = Number(learnCaseSelect.value);
  void loadLearnCase();
});

document.getElementById('learn-prev-btn')!.addEventListener('click', () => {
  learnCaseIndex = (learnCaseIndex - 1 + learnCaseList.length) % learnCaseList.length;
  void loadLearnCase();
});

document.getElementById('learn-next-btn')!.addEventListener('click', () => {
  learnCaseIndex = (learnCaseIndex + 1) % learnCaseList.length;
  void loadLearnCase();
});

navDuePill.addEventListener('click', () => {
  const modes: AlgMode[] = ['f2l', 'oll', 'pll', 'zbls', 'zbll'];
  for (const m of modes) {
    if (getDueCasesForMode(masteryMap, m, handStyle).length > 0) {
      openLearnDojo(m, undefined, true);
      return;
    }
  }
});

learnStartDueBtn.addEventListener('click', () => openLearnDojo(learnMode, undefined, true));

learnExitDueBtn.addEventListener('click', () => {
  learnInDueQueue = false;
  renderLearnCurriculumChrome();
  showToast('Exited Due Queue — browsing freely');
});

document.getElementById('learn-next-unseen-btn')!.addEventListener('click', () => {
  const dueNow = getDueCasesForMode(masteryMap, learnMode, handStyle);
  if (strictDueGate && dueNow.length > 0 && !learnInDueQueue) {
    showToast(`Clear ${dueNow.length} due ${learnMode.toUpperCase()} review${dueNow.length > 1 ? 's' : ''} first (or disable Gate in Settings)`);
    openLearnDojo(learnMode, undefined, true);
    return;
  }
  learnInDueQueue = false;
  for (let offset = 1; offset <= learnCaseList.length; offset++) {
    const idx = (learnCaseIndex + offset) % learnCaseList.length;
    if (getCaseProgress(masteryMap, learnCaseList[idx].id).status !== 'mastered') {
      learnCaseIndex = idx;
      void loadLearnCase();
      return;
    }
  }
  showToast(`All ${learnMode.toUpperCase()} cases mastered!`, true);
});

// Custom Algorithm Recorder Studio listeners
learnRecordBtn.addEventListener('click', () => {
  learnRecording = !learnRecording;
  learnRecordedMoves = [];
  learnRecorderCard.classList.toggle('hidden', !learnRecording);
  if (learnRecording) {
    const cur = getCurrentLearnCase();
    const existingCustom = getCustomAlg(cur.id);
    learnCustomInput.value = existingCustom ?? '';
    learnRecResetBtn.classList.toggle('hidden', !existingCustom);
    learnRecStatus.textContent = conn
      ? '● Live Smart Cube Capture ON'
      : 'Manual Edit Mode (Connect cube for live capture)';
    updateCustomAlgVerification();
  }
});

learnCustomInput.addEventListener('input', () => {
  learnRecordedMoves = learnCustomInput.value.trim().split(/\s+/).filter(Boolean);
  updateCustomAlgVerification();
});

document.getElementById('learn-rec-clear-btn')!.addEventListener('click', () => {
  learnRecordedMoves = [];
  learnCustomInput.value = '';
  updateCustomAlgVerification();
});

document.getElementById('learn-rec-close-btn')!.addEventListener('click', () => {
  learnRecording = false;
  learnRecordedMoves = [];
  learnRecorderCard.classList.add('hidden');
});

learnRecSaveBtn.addEventListener('click', () => {
  const cur = getCurrentLearnCase();
  const canonical = CASE_BANK[learnMode].find((c) => c.id === cur.id) ?? cur;
  const check = validateAlgForCase(learnMode, canonical.setup, learnCustomInput.value);
  if (!check.valid) return;

  setCustomAlg(cur.id, check.normalizedAlg);
  invalidateAlgGraphCache();
  scheduleCloudPush();
  learnRecording = false;
  learnRecordedMoves = [];
  learnRecorderCard.classList.add('hidden');
  learnCaseList = getOrderedLearnCases(learnMode, handStyle);
  const newIdx = learnCaseList.findIndex((c) => c.id === cur.id);
  if (newIdx >= 0) learnCaseIndex = newIdx;
  showToast(`Saved your custom alg for ${cur.name}!`, true);
  void loadLearnCase();
});

learnRecResetBtn.addEventListener('click', () => {
  const cur = getCurrentLearnCase();
  deleteCustomAlg(cur.id);
  invalidateAlgGraphCache();
  scheduleCloudPush();
  learnRecording = false;
  learnRecordedMoves = [];
  learnRecorderCard.classList.add('hidden');
  learnCaseList = getOrderedLearnCases(learnMode, handStyle);
  const newIdx = learnCaseList.findIndex((c) => c.id === cur.id);
  if (newIdx >= 0) learnCaseIndex = newIdx;
  showToast(`Restored default alg for ${cur.name}`);
  void loadLearnCase();
});

learnSwitchPartnerBtn.addEventListener('click', () => {
  const partnerId = learnSetupPlan?.setupCase?.id;
  if (!partnerId) return;
  openLearnDojo(learnMode, partnerId);
});

document.getElementById('learn-demo-slow-btn')!.addEventListener('click', () => void playLearnDemo(560));
document.getElementById('learn-demo-fast-btn')!.addEventListener('click', () => void playLearnDemo(210));
document.getElementById('learn-rechain-btn')!.addEventListener('click', () => void loadLearnCase(true));

learnPeekBtn.addEventListener('click', () => {
  learnPeekedThisRep = true;
  learnPeekingNow = !learnPeekingNow;
  renderLearnCurriculumChrome();
  renderLearnAlgGuide();
});

document.getElementById('learn-reset-rep-btn')!.addEventListener('click', () => {
  const cur = getCurrentLearnCase();
  delete masteryMap[cur.id];
  saveMasteryMap(masteryMap);
  showToast(`Reset progress for ${cur.name}`);
  void loadLearnCase();
});

learnMarkMasteredBtn.addEventListener('click', () => {
  const cur = getCurrentLearnCase();
  const prev = getCaseProgress(masteryMap, cur.id);
  if (prev.status === 'mastered') {
    masteryMap[cur.id] = { ...prev, status: 'learning', reps: Math.min(prev.reps, learnTargetReps - 1) };
    showToast(`${cur.name} moved back to Learning`);
  } else {
    masteryMap[cur.id] = {
      status: 'mastered',
      reps: Math.max(prev.reps, learnTargetReps),
      bestSec: prev.bestSec,
      lastPracticed: Date.now(),
    };
    triggerCelebrationBurst();
    showToast(`${cur.name} marked Mastered!`, true);
  }
  saveMasteryMap(masteryMap);
  renderLearnCurriculumChrome();
  renderLearnAlgGuide();
});

learnManualDoneBtn.addEventListener('click', () => {
  if (!manualMode) return;
  completeLearnRep(null);
});

// Connection & Hardware Listeners
connectBtn.addEventListener('click', () => void toggleBluetoothConnection());
homeConnectBtn.addEventListener('click', () => void toggleBluetoothConnection());
settingsConnectBtn.addEventListener('click', () => void toggleBluetoothConnection());

document.getElementById('reset-solved-btn')!.addEventListener('click', () => void resetHardwareToSolved());
document.getElementById('reset-solved-quick-btn')!.addEventListener('click', () => void resetHardwareToSolved());
document.getElementById('recenter-gyro-btn')!.addEventListener('click', () => {
  cube3d.recenterGyro();
  showToast('Gyroscope recentered');
});
document.getElementById('recenter-gyro-quick-btn')!.addEventListener('click', () => {
  cube3d.recenterGyro();
  showToast('Gyroscope recentered');
});

manualQuickBtn.addEventListener('click', () => {
  manualMode = !manualMode;
  persistSettings();
  syncManualUI();
  void prepareNextCase();
  showToast(manualMode ? 'Manual Timer Mode ON' : 'Smart Cube Mode ON');
});

manualPadBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  beginManualHold();
});
manualPadBtn.addEventListener('pointerup', (e) => {
  e.preventDefault();
  releaseManualHold();
});
manualPadBtn.addEventListener('pointercancel', releaseManualHold);

document.getElementById('zen-btn')!.addEventListener('click', () => {
  document.body.classList.toggle('zen-mode');
  requestAnimationFrame(() => cube3d.refreshSize());
});

// Train Controls
document.getElementById('rechain-btn')!.addEventListener('click', () => void rechainCurrentTarget(true));
document.getElementById('train-force-kociemba-btn')!.addEventListener('click', () => void rechainCurrentTarget(true));
document.getElementById('next-case-btn')!.addEventListener('click', () => void prepareNextCase());
document.getElementById('hint-btn')!.addEventListener('click', () => hintBar.classList.toggle('hidden'));

document.getElementById('diag-retry-btn')!.addEventListener('click', () => void rechainCurrentTarget(true));
document.getElementById('diag-skip-btn')!.addEventListener('click', () => {
  masteryLocked = false;
  diagnosticCard.classList.add('hidden');
  void prepareNextCase();
});

diagOptList.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-watch-opt]') as HTMLButtonElement | null;
  if (!btn) return;
  const optAlg = btn.dataset.watchOpt!;
  liveAlgEl.textContent = `Playing optimal solution: ${optAlg}`;
  void cube3d.replaySolve(startDisplayFacelets, optAlg.split(/\s+/).filter(Boolean));
});

document.getElementById('mode-tabs')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-mode]') as HTMLButtonElement | null;
  if (!btn) return;
  mode = btn.dataset.mode as TrainerMode;
  persistSettings();
  void prepareNextCase();
});

subsetDueBtn.addEventListener('click', () => {
  if (mode === 'full' || mode === 'll' || mode === 'cross' || mode === 'xcross') return;
  const due = getDueCasesForMode(masteryMap, mode, handStyle);
  if (due.length === 0) return;
  activeDueOnly[mode] = !activeDueOnly[mode];
  activeLearnedOnly[mode] = false;
  active2LookPreset[mode] = false;
  selectedSubsets[mode].clear();
  void prepareNextCase();
});

subsetPills.addEventListener('click', (e) => {
  if (mode === 'full' || mode === 'll' || mode === 'cross' || mode === 'xcross') return;
  const btn = (e.target as HTMLElement).closest('button[data-group]') as HTMLButtonElement | null;
  if (!btn) return;
  activeDueOnly[mode] = false;
  activeDueOnly[mode] = false;
  active2LookPreset[mode] = false;
  activeLearnedOnly[mode] = false;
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

subsetLearnedBtn.addEventListener('click', () => {
  if (mode === 'full' || mode === 'll' || mode === 'cross' || mode === 'xcross') return;
  const learned = getLearnedCasesForMode(mode);
  if (learned.length === 0) {
    showToast(`No ${mode.toUpperCase()} cases learned yet — opening Repetition Dojo!`);
    openLearnDojo(mode);
    return;
  }
  activeLearnedOnly[mode] = !activeLearnedOnly[mode];
  activeDueOnly[mode] = false;
  active2LookPreset[mode] = false;
  selectedSubsets[mode].clear();
  void prepareNextCase();
});

subset2LookBtn.addEventListener('click', () => {
  if (mode === 'full' || mode === 'll' || mode === 'cross' || mode === 'xcross') return;
  active2LookPreset[mode] = !active2LookPreset[mode];
  activeDueOnly[mode] = false;
  activeLearnedOnly[mode] = false;
  selectedSubsets[mode].clear();
  void prepareNextCase();
});

document.getElementById('subset-all-btn')!.addEventListener('click', () => {
  if (mode === 'full' || mode === 'll' || mode === 'cross' || mode === 'xcross') return;
  active2LookPreset[mode] = false;
  activeLearnedOnly[mode] = false;
  selectedSubsets[mode].clear();
  void prepareNextCase();
});

document.getElementById('depth-pills')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-depth]') as HTMLButtonElement | null;
  if (!btn) return;
  const depth = Number(btn.dataset.depth);
  if (mode === 'cross') crossDepth = depth;
  else xcrossDepth = depth;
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

// Library Controls
document.getElementById('lib-mode-tabs')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-lib-mode]') as HTMLButtonElement | null;
  if (!btn) return;
  libMode = btn.dataset.libMode as AlgMode;
  libGroupFilter = 'ALL';
  renderLibrary();
});
libGroupPills.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-lib-group]') as HTMLButtonElement | null;
  if (!btn) return;
  libGroupFilter = btn.dataset.libGroup!;
  renderLibrary();
});
libSearch.addEventListener('input', renderLibrary);
libSort.addEventListener('change', renderLibrary);
libGrid.addEventListener('click', (e) => {
  const learnBtn = (e.target as HTMLElement).closest('button[data-learn-id]') as HTMLButtonElement | null;
  if (learnBtn) {
    openLearnDojo(libMode, learnBtn.dataset.learnId);
    return;
  }
  const btn = (e.target as HTMLElement).closest('button[data-practice-id]') as HTMLButtonElement | null;
  if (!btn) return;
  const found = CASE_BANK[libMode].find((c) => c.id === btn.dataset.practiceId);
  if (!found) return;
  mode = libMode;
  persistSettings();
  navigateTo('train');
  void prepareNextCase(found);
});

// Stats Controls
document.getElementById('stats-mode-tabs')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-stats-mode]') as HTMLButtonElement | null;
  if (!btn) return;
  statsMode = btn.dataset.statsMode as TrainerMode;
  syncStatsTabs();
  renderStatsPage();
});

historyList.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button[data-replay-id]') as HTMLButtonElement | null;
  if (!btn) return;
  const rec = history.find((r) => r.id === btn.dataset.replayId);
  if (!rec || !rec.startDisplayFacelets || rec.moves.length === 0) return;
  navigateTo('train');
  liveAlgEl.textContent = `Replaying ${rec.caseName}: ${rec.moves.join(' ')}`;
  requestAnimationFrame(() => {
    cube3d.refreshSize();
    void cube3d.replaySolve(rec.startDisplayFacelets, rec.moves);
  });
});

document.getElementById('clear-log-btn')!.addEventListener('click', () => {
  history = history.filter((r) => r.mode !== statsMode);
  saveHistory(history);
  renderEngagementBadges();
  renderStatsPage();
});

document.getElementById('export-csv-btn')!.addEventListener('click', () => {
  const rows = history.filter((r) => r.mode === statsMode);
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
  a.download = `smartcube-${statsMode}-session.csv`;
  a.click();
  URL.revokeObjectURL(url);
});

// Settings Controls
inputModeSelect.addEventListener('change', () => {
  manualMode = inputModeSelect.value === 'manual';
  persistSettings();
  syncManualUI();
  if (activePage === 'learn') void loadLearnCase();
  else void prepareNextCase();
});
handStyleSelect.addEventListener('change', () => {
  handStyle = handStyleSelect.value as HandStyle;
  persistSettings();
  learnCaseList = getOrderedLearnCases(learnMode, handStyle);
  if (activePage === 'library') renderLibrary();
  if (activePage === 'learn') void loadLearnCase();
  else void prepareNextCase();
  showToast(`Algorithm ranking switched to ${handStyle}`);
});
paletteSelect.addEventListener('change', () => {
  colorPalette = paletteSelect.value as ColorPalette;
  cube3d.setColorPalette(colorPalette);
  renderReferenceBannerAndSlots();
  persistSettings();
});
orientationSelect.addEventListener('change', () => {
  orientation = orientationSelect.value as OrientationMode;
  persistSettings();
  cube3d.recenterGyro();
  if (!manualMode) cube3d.setFacelets(getCurrentDisplayFacelets());
  if (activePage === 'learn') void loadLearnCase();
  else void prepareNextCase();
});
dailyGoalSelect.addEventListener('change', () => {
  dailyGoal = Number(dailyGoalSelect.value);
  persistSettings();
  renderEngagementBadges();
});
gyroToggle.addEventListener('change', () => { cube3d.setGyroEnabled(gyroToggle.checked); persistSettings(); });
smartSetupToggle.addEventListener('change', () => {
  smartAlgSetup = smartSetupToggle.checked;
  persistSettings();
  if (activePage === 'learn') void loadLearnCase();
  else void rechainCurrentTarget();
});

function setWcaInspection(enabled: boolean) {
  wcaInspection = enabled;
  persistSettings();
  syncProDrillUI();
  if (phase === 'READY' && enabled) {
    inspCueStage = 0;
    tickReady();
  } else if (!enabled) {
    timerDisplay.classList.remove('insp-warn', 'insp-danger');
    if (phase === 'READY') timerDisplay.textContent = '0.00';
  }
  showToast(enabled ? 'WCA 15s Inspection ON (8s / 12s cues)' : 'WCA 15s Inspection OFF');
}

function setBlindExecute(enabled: boolean) {
  blindExecute = enabled;
  persistSettings();
  syncProDrillUI();
  syncBlindAndMetronome();
  showToast(enabled ? 'Blind Execute ON — cube hides on first turn' : 'Blind Execute OFF');
}

function setMetronome(enabled: boolean, bpm = metronomeBpm) {
  metronomeEnabled = enabled;
  metronomeBpm = bpm;
  persistSettings();
  syncProDrillUI();
  syncBlindAndMetronome();
}

wcaQuickBtn.addEventListener('click', () => setWcaInspection(!wcaInspection));
wcaToggle.addEventListener('change', () => setWcaInspection(wcaToggle.checked));

blindQuickBtn.addEventListener('click', () => setBlindExecute(!blindExecute));
blindToggle.addEventListener('change', () => setBlindExecute(blindToggle.checked));

metroQuickBtn.addEventListener('click', () => {
  setMetronome(!metronomeEnabled);
  showToast(metronomeEnabled ? `Metronome ON (${metronomeBpm} BPM)` : 'Metronome OFF');
});
metroToggle.addEventListener('change', () => setMetronome(metroToggle.checked));

metroBpmQuick.addEventListener('change', () => setMetronome(metronomeEnabled, Number(metroBpmQuick.value)));
metroBpmSelect.addEventListener('change', () => setMetronome(metronomeEnabled, Number(metroBpmSelect.value)));

function setFlashRecog(enabled: boolean, windowMs = flashWindowMs) {
  flashRecog = enabled;
  flashWindowMs = windowMs;
  persistSettings();
  syncProDrillUI();
  if (enabled && phase === 'READY' && isFlashEligibleMode(mode)) {
    triggerFlashWindow();
  } else {
    clearFlashWindow();
    syncBlindAndMetronome();
  }
}

flashQuickBtn.addEventListener('click', () => {
  setFlashRecog(!flashRecog);
  showToast(
    flashRecog
      ? flashWindowMs > 0
        ? `2-Sided Flash ON (${flashWindowMs}ms on LL modes)`
        : '2-Sided Camera Lock ON (Front + Right only)'
      : '2-Sided Flash OFF'
  );
});
flashToggle.addEventListener('change', () => setFlashRecog(flashToggle.checked));
flashMsQuick.addEventListener('change', () => setFlashRecog(flashRecog, Number(flashMsQuick.value)));
flashMsSelect.addEventListener('change', () => setFlashRecog(flashRecog, Number(flashMsSelect.value)));
flashReflashBtn.addEventListener('click', () => {
  triggerFlashWindow();
  syncBlindAndMetronome();
});
autoNextToggle.addEventListener('change', () => { autoChain = autoNextToggle.checked; persistSettings(); });
srsToggle.addEventListener('change', () => { smartSRS = srsToggle.checked; persistSettings(); });
dueGateToggle.addEventListener('change', () => {
  strictDueGate = dueGateToggle.checked;
  persistSettings();
  if (activePage === 'learn') renderLearnCurriculumChrome();
});
soundToggle.addEventListener('change', () => { soundFX.enabled = soundToggle.checked; persistSettings(); });
cnToggle.addEventListener('change', () => { colorNeutral = cnToggle.checked; persistSettings(); });
aufToggle.addEventListener('change', () => { strictAUF = aufToggle.checked; persistSettings(); });
simToggle.addEventListener('change', () => {
  showSim = simToggle.checked;
  simDrawer.classList.toggle('hidden', !showSim);
  persistSettings();
});
macInput.addEventListener('change', persistSettings);

// JSON Backup Export & Restore
const backupFileInput = document.getElementById('backup-file-input') as HTMLInputElement;
document.getElementById('backup-export-btn')!.addEventListener('click', () => {
  const json = exportBackupJSON(history, loadSettings(), masteryMap, loadCustomAlgs());
  const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `smartcube-studio-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Backup downloaded!', true);
});

document.getElementById('backup-import-btn')!.addEventListener('click', () => backupFileInput.click());

// Cloud Sync UI Listeners
navCloudPill.addEventListener('click', () => {
  if (cloudUserEmail) void syncWithCloudNow(false);
  else navigateTo('settings');
});

cloudSaveCfgBtn.addEventListener('click', () => {
  saveCloudConfig(cloudUrlInput.value, cloudKeyInput.value);
  updateCloudUI('local', 'Supabase credentials saved. Enter your email above to sign in.');
  showToast('Supabase credentials saved!', true);
});

cloudSendOtpBtn.addEventListener('click', async () => {
  const email = cloudEmailInput.value.trim();
  if (!email) {
    showToast('Enter your email address first');
    return;
  }
  if (!isCloudConfigured()) {
    cloudConfigDetails.open = true;
    showToast('Enter your Supabase Project URL & Anon Key below first');
    return;
  }
  try {
    cloudSendOtpBtn.disabled = true;
    cloudSendOtpBtn.textContent = 'Sending...';
    await sendCloudOtp(email);
    cloudOtpRow.classList.remove('hidden');
    showToast('Login code sent! Check your email inbox.', true);
    cloudOtpInput.focus();
  } catch (err) {
    console.error(err);
    showToast(err instanceof Error ? err.message : 'Failed to send code');
  } finally {
    cloudSendOtpBtn.disabled = false;
    cloudSendOtpBtn.textContent = 'Send Code';
  }
});

cloudVerifyOtpBtn.addEventListener('click', async () => {
  const email = cloudEmailInput.value.trim();
  const codeVal = cloudOtpInput.value.trim();
  if (!email || !codeVal) {
    showToast('Enter both email and verification code');
    return;
  }
  try {
    cloudVerifyOtpBtn.disabled = true;
    cloudVerifyOtpBtn.textContent = 'Verifying...';
    const user = await verifyCloudOtp(email, codeVal);
    cloudUserEmail = user.email ?? email;
    cloudOtpRow.classList.add('hidden');
    cloudOtpInput.value = '';
    await syncWithCloudNow(false);
  } catch (err) {
    console.error(err);
    showToast(err instanceof Error ? err.message : 'Invalid or expired code');
  } finally {
    cloudVerifyOtpBtn.disabled = false;
    cloudVerifyOtpBtn.textContent = 'Verify & Sync';
  }
});

cloudSyncNowBtn.addEventListener('click', () => void syncWithCloudNow(false));

cloudSignoutBtn.addEventListener('click', async () => {
  await signOutCloud();
  cloudUserEmail = null;
  updateCloudUI('local', 'Signed out — local data kept safely on this device.');
  showToast('Signed out of Cloud Sync');
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && cloudUserEmail) {
    void syncWithCloudNow(true);
  }
});
backupFileInput.addEventListener('change', async () => {
  const file = backupFileInput.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const imported = importBackupJSON(text);
    history = imported.history;
    saveHistory(history);
    if (imported.settings) {
      saveSettings({ ...loadSettings(), ...imported.settings });
    }
    if (imported.mastery) {
      masteryMap = imported.mastery;
      saveMasteryMap(masteryMap);
    }
    if (imported.customAlgs) {
      saveCustomAlgs(imported.customAlgs);
      invalidateAlgGraphCache();
    }
    renderEngagementBadges();
    renderHomeDashboard();
    showToast(`Restored ${history.length} solves, FSRS mastery & custom algs!`, true);
  } catch (err) {
    console.error(err);
    showToast('Invalid backup file');
  } finally {
    backupFileInput.value = '';
  }
});

// Virtual Cube Simulator Buttons
document.querySelectorAll<HTMLButtonElement>('[data-sim]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (manualMode) {
      manualMode = false;
      syncManualUI();
    }
    const displayMove = btn.dataset.sim!;
    const hwMove = remapMoveForOrientation(displayMove, orientation);
    if (activePage === 'learn') handleLearnMove(displayMove, hwMove);
    else handleMove(displayMove, hwMove);
  });
});

document.getElementById('auto-scramble-btn')!.addEventListener('click', () => {
  if (manualMode) {
    manualMode = false;
    syncManualUI();
  }
  hardwareFacelets = targetHardwareFacelets;
  cube3d.setFacelets(getCurrentDisplayFacelets());
  enterReadyPhase('Simulated scramble applied! Solve now.');
});

// Global Keyboard Handling
window.addEventListener('keydown', (e) => {
  if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'SELECT') return;

  if (e.code === 'Escape' && document.body.classList.contains('zen-mode')) {
    document.body.classList.remove('zen-mode');
    requestAnimationFrame(() => cube3d.refreshSize());
    return;
  }

  if (activePage === 'learn' && e.code === 'Space') {
    e.preventDefault();
    if (manualMode) completeLearnRep(null);
    else void playLearnDemo(560);
    return;
  }

  if (activePage !== 'train') return;

  if (manualMode) {
    if (phase === 'SOLVING') {
      e.preventDefault();
      stopManualSolve();
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) beginManualHold();
    }
    return;
  }

  if (e.code === 'Space') {
    e.preventDefault();
    if (masteryLocked) void rechainCurrentTarget(true);
    else void prepareNextCase();
  }
});

window.addEventListener('keyup', (e) => {
  if (manualMode && activePage === 'train' && e.code === 'Space') {
    e.preventDefault();
    releaseManualHold();
  }
});

// Boot
hydrateControlsFromSettings();
renderReferenceBannerAndSlots();
renderEngagementBadges();
if (!isWebBluetoothSupported() && !manualMode) {
  btNotice.classList.remove('hidden');
}
void prepareNextCase();

const initialHash = window.location.hash.replace('#', '') as PageId;
const validPages: PageId[] = ['home', 'train', 'library', 'learn', 'stats', 'settings'];
navigateTo(validPages.includes(initialHash) ? initialHash : 'home');
void initCloudSync();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
