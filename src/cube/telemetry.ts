import type { GanCubeEvent } from 'gan-web-bluetooth';
import { cubeTimestampLinearFit } from './ganConnection';

export type MovePacket = Extract<GanCubeEvent, { type: 'MOVE' }>;

export interface RawTurnSample {
  displayMove: string;
  localTs: number;
  packet?: MovePacket;
}

export interface MoveSplit {
  move: string;
  gapMs: number;
  isRegrip: boolean;
  isPause: boolean;
  isAuf?: boolean;
}

export interface SolveTelemetry {
  execSec: number;
  pauses: number;
  regrips: number;
  maxGapMs: number;
  splits: MoveSplit[];
  rhythmScore: number | null;
  bottleneckText: string;
  aufMove?: string;
  aufMs?: number;
}

function turnsOf(move: string): number {
  if (move.endsWith("'")) return 3;
  if (move.endsWith('2')) return 2;
  return 1;
}

function formatMove(face: string, turns: number): string {
  const n = ((turns % 4) + 4) % 4;
  if (n === 1) return face;
  if (n === 2) return `${face}2`;
  if (n === 3) return `${face}'`;
  return '';
}

export function computeSolveTelemetry(
  samples: RawTurnSample[],
  fallbackExecSec: number,
  metronomeBpm?: number,
  hasPostAuf = false
): SolveTelemetry {
  if (samples.length === 0) {
    return {
      execSec: Math.max(0.01, fallbackExecSec),
      pauses: 0,
      regrips: 0,
      maxGapMs: 0,
      splits: [],
      rhythmScore: null,
      bottleneckText: '',
    };
  }

  let timestamps = samples.map((s) => s.localTs);
  const packets = samples.map((s) => s.packet).filter((p): p is MovePacket => Boolean(p));

  if (packets.length === samples.length && packets.length >= 2) {
    try {
      const fitted = cubeTimestampLinearFit(packets);
      const valid = fitted
        .map((m) => m.localTimestamp)
        .filter((t): t is number => typeof t === 'number' && Number.isFinite(t));
      if (valid.length === samples.length) {
        const fittedSec = (valid[valid.length - 1] - valid[0]) / 1000;
        if (fittedSec > 0.04 && fittedSec < 600 && Math.abs(fittedSec - fallbackExecSec) <= 1.5) {
          timestamps = valid;
        }
      }
    } catch {
      // Keep local timestamps fallback
    }
  }

  const entries: { face: string; turns: number; startTs: number; endTs: number }[] = [];
  for (let i = 0; i < samples.length; i++) {
    const face = samples[i].displayMove[0];
    const turns = turnsOf(samples[i].displayMove);
    const ts = timestamps[i];
    const prev = entries[entries.length - 1];

    if (prev && prev.face === face) {
      const combined = (prev.turns + turns) % 4;
      if (combined === 0) {
        entries.pop();
      } else {
        prev.turns = combined;
        prev.endTs = ts;
      }
    } else {
      entries.push({ face, turns, startTs: ts, endTs: ts });
    }
  }

  const splits: MoveSplit[] = [];
  let pauses = 0;
  let regrips = 0;
  let maxGapMs = 0;
  let slowestMove = '';
  let slowestIdx = -1;

  for (let i = 0; i < entries.length; i++) {
    const move = formatMove(entries[i].face, entries[i].turns);
    const gapMs = i === 0 ? 0 : Math.max(0, Math.round(entries[i].startTs - entries[i - 1].endTs));
    const isPause = gapMs >= 300;
    const isRegrip = gapMs >= 180 && gapMs < 300;

    if (isPause) pauses++;
    if (isRegrip) regrips++;
    if (gapMs > maxGapMs) {
      maxGapMs = gapMs;
      slowestMove = move;
      slowestIdx = i + 1;
    }

    splits.push({ move, gapMs, isRegrip, isPause });
  }

  // Flag exact Post-AUF turn & hesitation latency when permutation completed prior to final U turn
  let aufMove: string | undefined;
  let aufMs: number | undefined;
  const lastSplit = splits[splits.length - 1];
  if (hasPostAuf && splits.length >= 2 && lastSplit && lastSplit.move.startsWith('U')) {
    lastSplit.isAuf = true;
    aufMove = lastSplit.move;
    aufMs = lastSplit.gapMs;
  }

  let execSec = Math.max(0.01, fallbackExecSec);
  if (timestamps.length >= 2) {
    const span = (timestamps[timestamps.length - 1] - timestamps[0]) / 1000;
    if (span > 0.04 && span < 600 && Math.abs(span - fallbackExecSec) <= 1.5) {
      execSec = span;
    }
  }

  let rhythmScore: number | null = null;
  if (metronomeBpm && splits.length >= 3) {
    const beatMs = 60000 / metronomeBpm;
    const gaps = splits.slice(1).map((s) => s.gapMs);
    const avgErrRatio = gaps.reduce((acc, g) => acc + Math.abs(g - beatMs) / beatMs, 0) / gaps.length;
    rhythmScore = Math.max(0, Math.min(100, Math.round(100 - avgErrRatio * 85)));
  }

  let bottleneckText = 'Fluid execution — zero regrip stalls!';
  if (splits.length <= 1) {
    bottleneckText = 'Clean single-move finish.';
  } else if (maxGapMs >= 300) {
    bottleneckText = `Biggest stall: ${maxGapMs}ms before ${slowestMove} (move #${slowestIdx})`;
  } else if (maxGapMs >= 180) {
    bottleneckText = `Mild regrip: ${maxGapMs}ms before ${slowestMove} (move #${slowestIdx})`;
  }

  return { execSec, pauses, regrips, maxGapMs, splits, rhythmScore, bottleneckText, aufMove, aufMs };
}

export function renderSplitTimelineHTML(splits: MoveSplit[], compact = false): string {
  if (!splits || splits.length === 0) return '';

  const totalGap = Math.max(1, splits.reduce((sum, s, idx) => sum + (idx === 0 ? 55 : Math.max(35, s.gapMs)), 0));
  const barSegments = splits
    .map((s, idx) => {
      const weight = idx === 0 ? 55 : Math.max(35, s.gapMs);
      const pct = ((weight / totalGap) * 100).toFixed(2);
      const cls = s.isAuf
        ? 'seg-auf'
        : s.isPause
        ? 'seg-pause'
        : s.isRegrip
        ? 'seg-regrip'
        : 'seg-fast';
      const tip = s.isAuf
        ? `Post-AUF ${s.move} (+${s.gapMs}ms)`
        : idx === 0
        ? `${s.move} (start)`
        : `${s.move} (+${s.gapMs}ms)`;
      return `<span class="tl-seg ${cls}" style="width:${pct}%" title="${tip}"></span>`;
    })
    .join('');

  if (compact) {
    return `<div class="tl-bar compact" aria-label="Move latency timeline">${barSegments}</div>`;
  }

  const chips = splits
    .map((s, idx) => {
      const msLabel = idx === 0 ? '0ms' : `${s.gapMs}ms`;
      if (s.isAuf) {
        const aufCls = s.gapMs >= 300 ? 'auf-slow' : s.gapMs >= 160 ? 'auf-warn' : 'auf-fast';
        return `<span class="split-chip ${aufCls}"><strong>AUF ${s.move}</strong><em>${msLabel}</em></span>`;
      }
      const cls = s.isPause ? 'pause' : s.isRegrip ? 'regrip' : 'fast';
      return `<span class="split-chip ${cls}"><strong>${s.move}</strong><em>${msLabel}</em></span>`;
    })
    .join('');

  return `
    <div class="tl-bar" aria-label="Proportional inter-move split bar">${barSegments}</div>
    <div class="split-chips">${chips}</div>
  `;
}
