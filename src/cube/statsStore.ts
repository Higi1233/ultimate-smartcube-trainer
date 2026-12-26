import type { TrainerMode } from './goalDetectors';
import type { OrientationMode } from './cubeEngine';
import type { TargetSlotOption } from './xcrossGen';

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
}

export interface AppSettings {
  mac: string;
  mode: TrainerMode;
  orientation: OrientationMode;
  xcrossDepth: number;
  targetSlot: TargetSlotOption;
  gyro: boolean;
  autoChain: boolean;
  colorNeutral: boolean;
  strictAUF: boolean;
  sound: boolean;
  smartSRS: boolean;
}

const SETTINGS_KEY = 'smartcube_trainer_settings_v2';
const HISTORY_KEY = 'smartcube_trainer_history_v2';
const MAX_HISTORY = 300;

export const DEFAULT_SETTINGS: AppSettings = {
  mac: 'DC:32:62:F7:3D:85',
  mode: 'xcross',
  orientation: 'white-bottom',
  xcrossDepth: 5,
  targetSlot: 'FR',
  gyro: true,
  autoChain: true,
  colorNeutral: false,
  strictAUF: false,
  sound: true,
  smartSRS: true,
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
    localStorage.setItem('gan_mac', s.mac);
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
  const avgTps = list.reduce((a, r) => a + r.tps, 0) / list.length;
  return { count: list.length, best, ao5, ao12, mean, avgTps };
}

// Weighted SRS picker: prioritizes unseen cases and slow-recognition/slow-execution cases, avoids immediate repeats
export function pickSmartCase<T extends { id: string }>(
  pool: T[],
  records: SolveRecord[],
  lastCaseId: string,
  useSmartSRS: boolean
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

  const weights = candidates.map((c) => {
    const stat = perCase.get(c.id);
    if (!stat) return 4.5; // High priority for unseen cases
    const avg = stat.sum / stat.count;
    // Slower cases resurface more frequently; mastered fast cases fade gently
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
