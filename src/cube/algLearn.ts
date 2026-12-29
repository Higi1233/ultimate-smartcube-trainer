import type { HandStyle } from './algScorer';
import { BEGINNER_PRESETS, CASE_BANK, getStyledCase, type AlgMode, type TrainerCase } from './cases';

export type MasteryStatus = 'new' | 'learning' | 'mastered';
export type LearnStage = 'guided' | 'faded' | 'blind';
export type ReviewGrade = 'again' | 'hard' | 'good' | 'easy';

export interface CaseProgress {
  status: MasteryStatus;
  reps: number;
  bestSec: number | null;
  lastPracticed: number;
  // FSRS-inspired spaced repetition telemetry
  stabilityDays?: number;
  difficulty?: number;
  dueAt?: number;
  lapses?: number;
  reviewCount?: number;
}

export interface AlgChunk {
  tokens: string[];
  tokenIndices: number[];
  isTrigger: boolean;
}

export interface GuidedStep {
  expectedMove: string;
  tokenIndex: number;
  isRecovery?: boolean;
}

const MASTERY_KEY = 'smartcube_trainer_mastery_v1';
const DAY_MS = 24 * 60 * 60 * 1000;

export function loadMasteryMap(): Record<string, CaseProgress> {
  try {
    const raw = localStorage.getItem(MASTERY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveMasteryMap(map: Record<string, CaseProgress>) {
  try {
    localStorage.setItem(MASTERY_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota issues
  }
}

export function getCaseProgress(map: Record<string, CaseProgress>, caseId: string): CaseProgress {
  const existing = map[caseId];
  if (!existing) {
    return {
      status: 'new',
      reps: 0,
      bestSec: null,
      lastPracticed: 0,
      stabilityDays: 0,
      difficulty: 5.0,
      dueAt: 0,
      lapses: 0,
      reviewCount: 0,
    };
  }
  return {
    stabilityDays: existing.status === 'mastered' ? 1.0 : 0,
    difficulty: 5.0,
    dueAt:
      existing.dueAt ??
      (existing.status === 'mastered' ? (existing.lastPracticed || Date.now()) + DAY_MS : 0),
    lapses: 0,
    reviewCount: existing.status === 'mastered' ? 1 : 0,
    ...existing,
  };
}

export function isCaseDue(prog: CaseProgress, now = Date.now()): boolean {
  if (prog.status !== 'mastered') return false;
  const due = prog.dueAt ?? (prog.lastPracticed ? prog.lastPracticed + DAY_MS : 0);
  return due > 0 && due <= now;
}

// Updates FSRS stability, difficulty, and next review timestamp
export function reviewCaseFSRS(
  prev: CaseProgress,
  grade: ReviewGrade,
  targetReps: number,
  execSec: number | null,
  now = Date.now()
): CaseProgress {
  const d = prev.difficulty ?? 5.0;
  const s = prev.stabilityDays ?? 0;
  const prevLapses = prev.lapses ?? 0;
  const prevReviews = prev.reviewCount ?? 0;

  let nextD = d;
  let nextS = s;
  let nextLapses = prevLapses;
  let nextDueAt = now + DAY_MS;

  if (grade === 'again') {
    nextLapses = prevLapses + 1;
    nextD = Math.min(10, Number((d + 1.2).toFixed(2)));
    nextS = Math.max(0.5, s > 0 ? Number((s * 0.35).toFixed(2)) : 0.5);
    // Schedules a 12-hour next-session retention check after a lapse
    nextDueAt = now + 12 * 60 * 60 * 1000;
  } else if (grade === 'hard') {
    nextD = Math.min(10, Number((d + 0.45).toFixed(2)));
    nextS = s <= 0 ? 0.75 : Math.max(1.0, Number((s * 1.25).toFixed(2)));
    nextDueAt = now + nextS * DAY_MS;
  } else if (grade === 'good') {
    nextD = Math.max(1, Number((d - 0.15).toFixed(2)));
    const factor = Math.max(1.4, 2.65 - nextD * 0.12);
    nextS = s <= 0 ? 1.0 : Math.min(180, Number((s * factor).toFixed(2)));
    nextDueAt = now + nextS * DAY_MS;
  } else {
    nextD = Math.max(1, Number((d - 0.5).toFixed(2)));
    const factor = Math.max(1.8, 3.25 - nextD * 0.12);
    nextS = s <= 0 ? 2.5 : Math.min(365, Number((s * factor).toFixed(2)));
    nextDueAt = now + nextS * DAY_MS;
  }

  const bestSec =
    execSec !== null ? (prev.bestSec === null ? execSec : Math.min(prev.bestSec, execSec)) : prev.bestSec;

  return {
    status: 'mastered',
    reps: Math.max(prev.reps + (grade === 'again' ? 0 : 1), targetReps),
    bestSec,
    lastPracticed: now,
    stabilityDays: nextS,
    difficulty: nextD,
    dueAt: nextDueAt,
    lapses: nextLapses,
    reviewCount: prevReviews + 1,
  };
}

export function formatDueLabel(prog: CaseProgress, now = Date.now()): string {
  if (prog.status === 'new') return 'New';
  if (prog.status === 'learning') return `Learning (${prog.reps} reps)`;
  if (isCaseDue(prog, now)) return 'Due Now';
  const due = prog.dueAt ?? now + DAY_MS;
  const diffMs = Math.max(0, due - now);
  const hours = Math.round(diffMs / (60 * 60 * 1000));
  if (hours < 24) return `Review in ${Math.max(1, hours)}h`;
  const days = Math.round(diffMs / DAY_MS);
  return `Review in ${days}d`;
}

export function getDueCasesForMode(
  map: Record<string, CaseProgress>,
  mode: AlgMode,
  style: HandStyle,
  now = Date.now()
): TrainerCase[] {
  return CASE_BANK[mode]
    .filter((c) => isCaseDue(getCaseProgress(map, c.id), now))
    .map((c) => getStyledCase(c, style))
    .sort((a, b) => {
      const aDue = getCaseProgress(map, a.id).dueAt ?? 0;
      const bDue = getCaseProgress(map, b.id).dueAt ?? 0;
      return aDue - bDue; // Most overdue first
    });
}

export function getTotalDueCount(map: Record<string, CaseProgress>, now = Date.now()): number {
  const modes: AlgMode[] = ['f2l', 'oll', 'pll', 'zbls', 'zbll'];
  let total = 0;
  for (const m of modes) {
    for (const c of CASE_BANK[m]) {
      if (isCaseDue(getCaseProgress(map, c.id), now)) total++;
    }
  }
  return total;
}

export function getSetMasterySummary(
  map: Record<string, CaseProgress>,
  mode: AlgMode,
  now = Date.now()
): { mastered: number; learning: number; due: number; total: number } {
  const list = CASE_BANK[mode];
  let mastered = 0;
  let learning = 0;
  let due = 0;
  for (const c of list) {
    const prog = getCaseProgress(map, c.id);
    if (prog.status === 'mastered') {
      mastered++;
      if (isCaseDue(prog, now)) due++;
    } else if (prog.status === 'learning') {
      learning++;
    }
  }
  return { mastered, learning, due, total: list.length };
}

export function getOrderedLearnCases(mode: AlgMode, style: HandStyle): TrainerCase[] {
  const presetIds = BEGINNER_PRESETS[mode]?.ids;
  return CASE_BANK[mode]
    .map((c) => getStyledCase(c, style))
    .sort((a, b) => {
      const a2 = presetIds?.has(a.id) ? 0 : 1;
      const b2 = presetIds?.has(b.id) ? 0 : 1;
      if (a2 !== b2) return a2 - b2;
      if (b.smoothness !== a.smoothness) return b.smoothness - a.smoothness;
      return a.stm - b.stm;
    });
}

export function getRepStage(completedReps: number, targetReps: number): LearnStage {
  const guidedEnd = Math.max(2, Math.round(targetReps * 0.4));
  const fadedEnd = Math.max(guidedEnd + 1, Math.round(targetReps * 0.65));
  if (completedReps < guidedEnd) return 'guided';
  if (completedReps < fadedEnd) return 'faded';
  return 'blind';
}

const KNOWN_TRIGGERS = [
  "R U R' U'",
  "R' U' R U",
  "R U' R' U'",
  "R' F R F'",
  "F R' F' R",
  "R U R' U",
  "R U2 R'",
  "R' U2 R",
  "R U R'",
  "R U' R'",
  "R' U R",
  "R' U' R",
  "r U R' U'",
  "r' F R F'",
  "L' U' L U",
  "L U L' U'",
  "L' U L",
  "L' U' L",
  "L U' L'",
  "L U L'",
  "L' U2 L",
  "L U2 L'",
  "M2 U M2",
  "M' U M'",
];

export function chunkAlgorithm(alg: string): { tokens: string[]; chunks: AlgChunk[] } {
  const tokens = alg.trim().split(/\s+/).filter(Boolean);
  const chunks: AlgChunk[] = [];
  let i = 0;

  while (i < tokens.length) {
    let matchedLen = 0;
    for (const trig of KNOWN_TRIGGERS) {
      const parts = trig.split(' ');
      if (i + parts.length <= tokens.length) {
        let ok = true;
        for (let k = 0; k < parts.length; k++) {
          if (tokens[i + k] !== parts[k]) {
            ok = false;
            break;
          }
        }
        if (ok) {
          matchedLen = parts.length;
          break;
        }
      }
    }

    if (matchedLen > 0) {
      const slice = tokens.slice(i, i + matchedLen);
      chunks.push({
        tokens: slice,
        tokenIndices: slice.map((_, idx) => i + idx),
        isTrigger: true,
      });
      i += matchedLen;
    } else {
      const take = Math.min(3, tokens.length - i);
      let cut = take;
      for (let offset = 1; offset < take; offset++) {
        const startsTrigger = KNOWN_TRIGGERS.some((trig) => {
          const parts = trig.split(' ');
          return (
            i + offset + parts.length <= tokens.length &&
            parts.every((p, k) => tokens[i + offset + k] === p)
          );
        });
        if (startsTrigger) {
          cut = offset;
          break;
        }
      }
      const slice = tokens.slice(i, i + cut);
      chunks.push({
        tokens: slice,
        tokenIndices: slice.map((_, idx) => i + idx),
        isTrigger: false,
      });
      i += cut;
    }
  }

  return { tokens, chunks };
}

type FaceChar = 'U' | 'D' | 'R' | 'L' | 'F' | 'B';
type FrameMap = Record<FaceChar, FaceChar>;

function rotateFrameOnce(f: FrameMap, axis: 'x' | 'y' | 'z'): FrameMap {
  if (axis === 'x') return { U: f.F, F: f.D, D: f.B, B: f.U, R: f.R, L: f.L };
  if (axis === 'y') return { U: f.U, D: f.D, F: f.R, L: f.F, B: f.L, R: f.B };
  return { U: f.L, R: f.U, D: f.R, L: f.D, F: f.F, B: f.B };
}

function rotateFrame(f: FrameMap, axis: 'x' | 'y' | 'z', turns: number): FrameMap {
  let out = { ...f };
  const n = ((turns % 4) + 4) % 4;
  for (let i = 0; i < n; i++) out = rotateFrameOnce(out, axis);
  return out;
}

function suffixToTurns(suf: string): number {
  if (suf === "'") return 3;
  if (suf === '2') return 2;
  return 1;
}

function turnsToMove(face: string, turns: number): string {
  const n = ((turns % 4) + 4) % 4;
  if (n === 1) return face;
  if (n === 2) return `${face}2`;
  if (n === 3) return `${face}'`;
  return '';
}

export function buildGuidedQueue(alg: string): { queue: GuidedStep[]; hasSlice: boolean } {
  const tokens = alg.trim().split(/\s+/).filter(Boolean);
  let frame: FrameMap = { U: 'U', D: 'D', R: 'R', L: 'L', F: 'F', B: 'B' };
  const queue: GuidedStep[] = [];
  let hasSlice = false;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const base = tok[0];
    const suf = tok.slice(1);
    const turns = suffixToTurns(suf);

    if (base === 'U' || base === 'D' || base === 'R' || base === 'L' || base === 'F' || base === 'B') {
      queue.push({ expectedMove: `${frame[base]}${suf}`, tokenIndex: i });
    } else if (base === 'x' || base === 'y' || base === 'z') {
      frame = rotateFrame(frame, base, turns);
    } else if (base === 'r') {
      queue.push({ expectedMove: `${frame.L}${suf}`, tokenIndex: i });
      frame = rotateFrame(frame, 'x', turns);
    } else if (base === 'l') {
      queue.push({ expectedMove: `${frame.R}${suf}`, tokenIndex: i });
      frame = rotateFrame(frame, 'x', -turns);
    } else if (base === 'u') {
      queue.push({ expectedMove: `${frame.D}${suf}`, tokenIndex: i });
      frame = rotateFrame(frame, 'y', turns);
    } else if (base === 'd') {
      queue.push({ expectedMove: `${frame.U}${suf}`, tokenIndex: i });
      frame = rotateFrame(frame, 'y', -turns);
    } else if (base === 'f') {
      queue.push({ expectedMove: `${frame.B}${suf}`, tokenIndex: i });
      frame = rotateFrame(frame, 'z', turns);
    } else if (base === 'b') {
      queue.push({ expectedMove: `${frame.F}${suf}`, tokenIndex: i });
      frame = rotateFrame(frame, 'z', -turns);
    } else if (base === 'M' || base === 'E' || base === 'S') {
      hasSlice = true;
    }
  }

  return { queue, hasSlice };
}

export function advanceGuidedQueue(
  queue: GuidedStep[],
  displayMove: string
): { nextQueue: GuidedStep[]; wasWrong: boolean } {
  if (queue.length === 0) return { nextQueue: [], wasWrong: false };
  const next = queue.map((q) => ({ ...q }));
  const head = next[0];
  const headFace = head.expectedMove[0];
  const gotFace = displayMove[0];
  const headTurns = suffixToTurns(head.expectedMove.slice(1));
  const gotTurns = suffixToTurns(displayMove.slice(1));

  if (headFace === gotFace) {
    const rem = (headTurns - gotTurns + 4) % 4;
    if (rem === 0) {
      next.shift();
      return { nextQueue: next, wasWrong: false };
    }
    const wasPartialDouble = headTurns === 2 && (rem === 1 || rem === 3);
    next[0].expectedMove = turnsToMove(headFace, rem);
    return { nextQueue: next, wasWrong: !wasPartialDouble };
  }

  const invMove = turnsToMove(gotFace, 4 - gotTurns);
  next.unshift({ expectedMove: invMove, tokenIndex: head.tokenIndex, isRecovery: true });
  return { nextQueue: next, wasWrong: true };
}
