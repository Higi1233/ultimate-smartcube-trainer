import type { TrainerMode } from './goalDetectors';
import type { OrientationMode } from './cubeEngine';
import type { TargetSlotOption } from './xcrossGen';
import type { HandStyle } from './algScorer';
import type { MoveSplit } from './telemetry';
import type { CfopStageSplit } from './cfopTracker';
import type { LlTransitionSplit } from './llTracker';
import type { CaseProgress } from './algLearn';
import type { CustomAlgMap } from './customAlgs';

export type ColorPalette = 'standard' | 'high-contrast';

export interface SolveRecord {
  id: string;
  ts: number;
  mode: TrainerMode;
  caseId: string;
  caseName: string;
  preSec: number;
  execSec: number;
  headlineSec: number;
  moves: string[];
  tps: number;
  pauses: number;
  refAlg: string;
  targetDepth?: number;
  startDisplayFacelets: string;
  moveSplits?: MoveSplit[];
  rhythmScore?: number | null;
  inspPenalty?: '+2' | 'DNF';
  cfopSplits?: CfopStageSplit[];
  rotations?: number;
  aufMove?: string;
  aufMs?: number;
  llSplit?: LlTransitionSplit;
}

export interface AppSettings {
  mac: string;
  mode: TrainerMode;
  orientation: OrientationMode;
  crossDepth: number;
  xcrossDepth: number;
  targetSlot: TargetSlotOption;
  gyro: boolean;
  autoChain: boolean;
  colorNeutral: boolean;
  strictAUF: boolean;
  sound: boolean;
  smartSRS: boolean;
  dailyGoal: number;
  showSim: boolean;
  manualMode: boolean;
  handStyle: HandStyle;
  colorPalette: ColorPalette;
  smartAlgSetup: boolean;
  wcaInspection: boolean;
  blindExecute: boolean;
  metronomeEnabled: boolean;
  metronomeBpm: number;
  strictDueGate: boolean;
  flashRecog: boolean;
  flashWindowMs: number;
}

const SETTINGS_KEY = 'smartcube_trainer_settings_v2';
const HISTORY_KEY = 'smartcube_trainer_history_v2';
const MAX_HISTORY = 500;

export const DEFAULT_SETTINGS: AppSettings = {
  mac: '',
  mode: 'xcross',
  orientation: 'white-bottom',
  crossDepth: 4,
  xcrossDepth: 5,
  targetSlot: 'FR',
  gyro: true,
  autoChain: true,
  colorNeutral: false,
  strictAUF: false,
  sound: true,
  smartSRS: true,
  dailyGoal: 25,
  showSim: false,
  manualMode: false,
  handStyle: 'RH',
  colorPalette: 'standard',
  smartAlgSetup: true,
  wcaInspection: false,
  blindExecute: false,
  metronomeEnabled: false,
  metronomeBpm: 180,
  strictDueGate: true,
  flashRecog: false,
  flashWindowMs: 400,
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) {
      const legacyMac = localStorage.getItem('gan_mac');
      return { ...DEFAULT_SETTINGS, ...(legacyMac ? { mac: legacyMac } : {}) };
    }
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: AppSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    if (s.mac.trim()) localStorage.setItem('gan_mac', s.mac.trim());
  } catch {
    // Ignore storage quota issues
  }
}

export function loadHistory(): SolveRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveHistory(records: SolveRecord[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(records.slice(0, MAX_HISTORY)));
  } catch {
    // Ignore storage quota issues
  }
}

export function exportBackupJSON(
  records: SolveRecord[],
  currentSettings: AppSettings,
  mastery?: Record<string, CaseProgress>,
  customAlgs?: CustomAlgMap
): string {
  return JSON.stringify(
    {
      app: 'SmartCube Studio',
      version: 3,
      exportedAt: new Date().toISOString(),
      settings: currentSettings,
      history: records,
      mastery: mastery ?? {},
      customAlgs: customAlgs ?? {},
    },
    null,
    2
  );
}

export function importBackupJSON(rawText: string): {
  history: SolveRecord[];
  settings?: Partial<AppSettings>;
  mastery?: Record<string, CaseProgress>;
  customAlgs?: CustomAlgMap;
} {
  const parsed = JSON.parse(rawText);
  if (!parsed || !Array.isArray(parsed.history)) {
    throw new Error('Invalid backup file: missing history array.');
  }
  const validHistory: SolveRecord[] = parsed.history.filter(
    (r: unknown): r is SolveRecord =>
      Boolean(
        r &&
          typeof r === 'object' &&
          typeof (r as SolveRecord).id === 'string' &&
          typeof (r as SolveRecord).headlineSec === 'number'
      )
  );
  return {
    history: validHistory.slice(0, MAX_HISTORY),
    settings: parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : undefined,
    mastery: parsed.mastery && typeof parsed.mastery === 'object' ? parsed.mastery : undefined,
    customAlgs: parsed.customAlgs && typeof parsed.customAlgs === 'object' ? parsed.customAlgs : undefined,
  };
}

function trimmedAverage(values: number[]): number | null {
  if (values.length < 3) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const trim = Math.max(1, Math.ceil(values.length * 0.05));
  const slice = sorted.slice(trim, sorted.length - trim);
  if (slice.length === 0) return null;
  return slice.reduce((acc, v) => acc + v, 0) / slice.length;
}

export interface ModeKPIs {
  count: number;
  best: number | null;
  ao5: number | null;
  ao12: number | null;
  mean: number | null;
  avgTps: number | null;
}

export function computeModeKPIs(records: SolveRecord[], mode: TrainerMode): ModeKPIs {
  const list = records.filter((r) => r.mode === mode);
  if (list.length === 0) {
    return { count: 0, best: null, ao5: null, ao12: null, mean: null, avgTps: null };
  }
  const times = list.map((r) => r.headlineSec);
  const best = Math.min(...times);
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  const ao5 = list.length >= 5 ? trimmedAverage(times.slice(0, 5)) : null;
  const ao12 = list.length >= 12 ? trimmedAverage(times.slice(0, 12)) : null;
  const tpsList = list.filter((r) => r.tps > 0);
  const avgTps = tpsList.length > 0 ? tpsList.reduce((a, r) => a + r.tps, 0) / tpsList.length : null;
  return { count: list.length, best, ao5, ao12, mean, avgTps };
}

export function pickSmartCase<T extends { id: string }>(
  pool: T[],
  records: SolveRecord[],
  lastCaseId: string,
  useSmartSRS: boolean,
  masteryMap?: Record<string, CaseProgress>
): T {
  const candidates = pool.length > 1 ? pool.filter((c) => c.id !== lastCaseId) : pool;
  if (!useSmartSRS || candidates.length <= 1) {
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  const perCase = new Map<string, { sum: number; count: number }>();
  for (const r of records) {
    const cur = perCase.get(r.caseId) ?? { sum: 0, count: 0 };
    cur.sum += r.headlineSec;
    cur.count += 1;
    perCase.set(r.caseId, cur);
  }

  const now = Date.now();
  const weights = candidates.map((c) => {
    const prog = masteryMap?.[c.id];
    if (prog && prog.status === 'mastered' && (prog.dueAt ?? 0) > 0 && (prog.dueAt ?? 0) <= now) {
      return 12.0; // Strongly prioritize FSRS due reviews
    }
    const stat = perCase.get(c.id);
    if (!stat) return 4.5;
    const avg = stat.sum / stat.count;
    return Math.max(0.6, Math.min(8, avg * 1.15 + (stat.count < 3 ? 1.0 : 0)));
  });

  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let cursor = Math.random() * totalWeight;
  for (let i = 0; i < candidates.length; i++) {
    cursor -= weights[i];
    if (cursor <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}
