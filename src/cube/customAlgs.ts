import {
  applyAlg,
  getOrientedFacelets,
  normalizeMoveToken,
  SOLVED_FACELETS,
} from './cubeEngine';
import { checkGoal } from './goalDetectors';
import type { AlgMode } from './cases';

export type CustomAlgMap = Record<string, string>;

const CUSTOM_ALGS_KEY = 'smartcube_trainer_custom_algs_v1';

let cache: CustomAlgMap | null = null;

export function loadCustomAlgs(): CustomAlgMap {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(CUSTOM_ALGS_KEY);
    if (!raw) {
      cache = {};
      return cache;
    }
    const parsed = JSON.parse(raw);
    cache = parsed && typeof parsed === 'object' ? (parsed as CustomAlgMap) : {};
    return cache;
  } catch {
    cache = {};
    return cache;
  }
}

export function saveCustomAlgs(map: CustomAlgMap) {
  cache = { ...map };
  try {
    localStorage.setItem(CUSTOM_ALGS_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota issues
  }
}

export function getCustomAlg(caseId: string): string | undefined {
  return loadCustomAlgs()[caseId];
}

export function setCustomAlg(caseId: string, alg: string) {
  const next = { ...loadCustomAlgs() };
  const cleaned = alg.trim().replace(/\s+/g, ' ');
  if (cleaned) next[caseId] = cleaned;
  else delete next[caseId];
  saveCustomAlgs(next);
}

export function deleteCustomAlg(caseId: string) {
  const next = { ...loadCustomAlgs() };
  delete next[caseId];
  saveCustomAlgs(next);
}

export interface CustomAlgValidation {
  valid: boolean;
  normalizedAlg: string;
  matchedPreAuf: string;
  reason: string;
}

// Mathematically verifies that a recorded/typed alg solves the target case (across any U pre-AUF & final orientation)
export function validateAlgForCase(
  mode: AlgMode,
  canonicalSetup: string,
  candidateAlg: string
): CustomAlgValidation {
  const rawTokens = candidateAlg.trim().split(/\s+/).filter(Boolean);
  if (rawTokens.length === 0) {
    return {
      valid: false,
      normalizedAlg: '',
      matchedPreAuf: '',
      reason: 'Turn your smart cube or type moves to record your algorithm.',
    };
  }

  const normalized: string[] = [];
  for (const tok of rawTokens) {
    const norm = normalizeMoveToken(tok);
    if (!norm) {
      return {
        valid: false,
        normalizedAlg: '',
        matchedPreAuf: '',
        reason: `Unrecognized move token: "${tok}"`,
      };
    }
    normalized.push(norm);
  }

  const normalizedAlg = normalized.join(' ');
  const baseCaseState = applyAlg(SOLVED_FACELETS, canonicalSetup);
  const preAufs = ['', 'U', "U'", 'U2'];

  for (const pre of preAufs) {
    const startState = pre ? applyAlg(baseCaseState, pre) : baseCaseState;
    const endState = applyAlg(startState, normalizedAlg);
    const all24 = getOrientedFacelets(endState, 'white-bottom', true);
    if (all24.some((f) => checkGoal(f, mode, { strictAUF: false }))) {
      return {
        valid: true,
        normalizedAlg,
        matchedPreAuf: pre,
        reason: pre
          ? `Verified valid ${mode.toUpperCase()} solution (with ${pre} pre-AUF) ✓`
          : `Verified valid ${mode.toUpperCase()} solution ✓`,
      };
    }
  }

  return {
    valid: false,
    normalizedAlg,
    matchedPreAuf: '',
    reason: `Does not solve this ${mode.toUpperCase()} case yet (${normalized.length} moves entered).`,
  };
}
