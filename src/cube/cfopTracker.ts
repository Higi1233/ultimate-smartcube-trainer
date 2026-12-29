import {
  getOrientedFacelets,
  pushCompressedMove,
  type OrientationMode,
} from './cubeEngine';
import {
  countSolvedF2LSlots,
  isCrossSolved,
  isCubeSolved,
  isF2LSolved,
  isOLLSolved,
} from './goalDetectors';

export type CfopPhaseKey = 'cross' | 'f2l1' | 'f2l2' | 'f2l3' | 'f2l4' | 'oll' | 'pll';

export interface CfopStageSplit {
  key: CfopPhaseKey;
  label: string;
  totalSec: number;
  recogSec: number;
  execSec: number;
  moves: number;
  tps: number;
  note?: string;
}

export interface CfopSummary {
  stages: CfopStageSplit[];
  rotations: number;
  bottleneckMode: 'cross' | 'f2l' | 'oll' | 'pll';
  bottleneckLabel: string;
  bottleneckDetail: string;
}

const STAGE_DEFS: { key: CfopPhaseKey; label: string }[] = [
  { key: 'cross', label: 'Cross' },
  { key: 'f2l1', label: 'F2L 1' },
  { key: 'f2l2', label: 'F2L 2' },
  { key: 'f2l3', label: 'F2L 3' },
  { key: 'f2l4', label: 'F2L 4' },
  { key: 'oll', label: 'OLL' },
  { key: 'pll', label: 'PLL' },
];

// Tracks physical vertical-axis (y / y' / y2) rotations from smart-cube gyroscope quaternions
export class GyroRotationTracker {
  private active = false;
  private startQInv: { x: number; y: number; z: number; w: number } | null = null;
  private anchorYaw = 0;
  private lastRotTs = 0;
  public count = 0;

  public reset() {
    this.active = false;
    this.startQInv = null;
    this.anchorYaw = 0;
    this.lastRotTs = 0;
    this.count = 0;
  }

  public start() {
    this.reset();
    this.active = true;
  }

  public stop(): number {
    this.active = false;
    return this.count;
  }

  public feed(q: { x: number; y: number; z: number; w: number }, now = performance.now()) {
    if (!this.active) return;

    // Match cube3d.ts coordinate mapping: (x, z, -y, w)
    const len = Math.hypot(q.x, q.z, -q.y, q.w) || 1;
    const mx = q.x / len;
    const my = q.z / len;
    const mz = -q.y / len;
    const mw = q.w / len;

    if (!this.startQInv) {
      this.startQInv = { x: -mx, y: -my, z: -mz, w: mw };
      this.anchorYaw = 0;
      return;
    }

    const a = this.startQInv;
    const rx = a.w * mx + a.x * mw + a.y * mz - a.z * my;
    const ry = a.w * my - a.x * mz + a.y * mw + a.z * mx;
    const rz = a.w * mz + a.x * my - a.y * mx + a.z * mw;
    const rw = a.w * mw - a.x * mx - a.y * my - a.z * mz;

    // Yaw angle around vertical Y axis
    const yaw = Math.atan2(2 * (rw * ry + rx * rz), 1 - 2 * (ry * ry + rz * rz));
    let diff = yaw - this.anchorYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    const absDiff = Math.abs(diff);
    if (absDiff >= 1.22 && now - this.lastRotTs >= 320) {
      this.count += absDiff >= 2.45 ? 2 : 1;
      this.anchorYaw = yaw;
      this.lastRotTs = now;
    }
  }
}

export class CfopSessionTracker {
  private active = false;
  private stageIdx = 0;
  private stageStartTs = 0;
  private stageFirstTurnTs = 0;
  private stageMoves: string[] = [];
  private lockedBottomColor: string | null = null;
  private completed: CfopStageSplit[] = [];

  public reset() {
    this.active = false;
    this.stageIdx = 0;
    this.stageStartTs = 0;
    this.stageFirstTurnTs = 0;
    this.stageMoves = [];
    this.lockedBottomColor = null;
    this.completed = [];
  }

  public start(startTs: number) {
    this.reset();
    this.active = true;
    this.stageStartTs = startTs;
  }

  public onTurn(
    hardwareFacelets: string,
    orientation: OrientationMode,
    colorNeutral: boolean,
    displayMove: string,
    turnTs: number
  ) {
    if (!this.active || this.stageIdx >= STAGE_DEFS.length) return;

    if (this.stageFirstTurnTs === 0) {
      this.stageFirstTurnTs = turnTs;
    }
    this.stageMoves = pushCompressedMove(this.stageMoves, displayMove);

    const candidates = getOrientedFacelets(hardwareFacelets, orientation, colorNeutral);
    let evalState: string | null = null;

    if (this.lockedBottomColor) {
      evalState = candidates.find((f) => f[31] === this.lockedBottomColor) ?? candidates[0];
    } else {
      const crossed = candidates.find((f) => isCrossSolved(f));
      if (crossed) {
        this.lockedBottomColor = crossed[31];
        evalState = crossed;
      }
    }

    if (!evalState) return;

    const slots = countSolvedF2LSlots(evalState);
    const f2lDone = isF2LSolved(evalState);
    const ollDone = f2lDone && isOLLSolved(evalState);
    const cubeDone = isCubeSolved(evalState);

    const reached = [
      isCrossSolved(evalState),
      slots >= 1,
      slots >= 2,
      slots >= 3,
      f2lDone,
      ollDone,
      cubeDone,
    ];

    let advancedOnThisTurn = 0;
    while (this.stageIdx < STAGE_DEFS.length && reached[this.stageIdx]) {
      const def = STAGE_DEFS[this.stageIdx];
      const isSkipOrCombo = advancedOnThisTurn > 0;
      const moveCount = isSkipOrCombo ? 0 : this.stageMoves.length;
      const totalSec = isSkipOrCombo ? 0 : Math.max(0.01, (turnTs - this.stageStartTs) / 1000);
      const recogSec = isSkipOrCombo
        ? 0
        : this.stageIdx === 0
        ? 0
        : Math.max(0, (this.stageFirstTurnTs - this.stageStartTs) / 1000);
      const execSec = isSkipOrCombo ? 0 : Math.max(0, totalSec - recogSec);
      const tps = totalSec > 0 ? moveCount / totalSec : 0;

      let note: string | undefined;
      if (isSkipOrCombo) {
        if (def.key === 'f2l1') note = 'XCross!';
        else if (def.key === 'oll' || def.key === 'pll') note = 'Skip';
        else note = 'Multi-Slot';
      }

      this.completed.push({
        key: def.key,
        label: def.label,
        totalSec,
        recogSec,
        execSec,
        moves: moveCount,
        tps,
        note,
      });

      this.stageIdx++;
      advancedOnThisTurn++;
      this.stageStartTs = turnTs;
      this.stageFirstTurnTs = 0;
      this.stageMoves = [];
    }
  }

  public finalize(rotations: number): CfopSummary {
    this.active = false;
    const stages = [...this.completed];
    const total = Math.max(0.01, stages.reduce((s, st) => s + st.totalSec, 0));

    // Compare each major CFOP group against ideal sub-10 ratios (Cross 12%, F2L 50%, OLL 16%, PLL 22%)
    const crossSec = stages.find((s) => s.key === 'cross')?.totalSec ?? 0;
    const f2lStages = stages.filter((s) => s.key.startsWith('f2l'));
    const f2lSec = f2lStages.reduce((s, st) => s + st.totalSec, 0);
    const ollSec = stages.find((s) => s.key === 'oll')?.totalSec ?? 0;
    const pllSec = stages.find((s) => s.key === 'pll')?.totalSec ?? 0;

    const groups: {
      mode: 'cross' | 'f2l' | 'oll' | 'pll';
      label: string;
      sec: number;
      targetShare: number;
      detail: string;
    }[] = [
      {
        mode: 'cross',
        label: 'Cross',
        sec: crossSec,
        targetShare: 0.12,
        detail: `${crossSec.toFixed(2)}s (${stages.find((s) => s.key === 'cross')?.moves ?? 0}m) — aim for ≤8 moves in 1 look`,
      },
      {
        mode: 'f2l',
        label: 'F2L',
        sec: f2lSec,
        targetShare: 0.5,
        detail: `${f2lSec.toFixed(2)}s (${f2lStages.reduce((a, b) => a + b.recogSec, 0).toFixed(2)}s lookahead pauses)`,
      },
      {
        mode: 'oll',
        label: 'OLL',
        sec: ollSec,
        targetShare: 0.16,
        detail: `${ollSec.toFixed(2)}s (${(stages.find((s) => s.key === 'oll')?.recogSec ?? 0).toFixed(2)}s recog)`,
      },
      {
        mode: 'pll',
        label: 'PLL',
        sec: pllSec,
        targetShare: 0.22,
        detail: `${pllSec.toFixed(2)}s (${(stages.find((s) => s.key === 'pll')?.recogSec ?? 0).toFixed(2)}s recog)`,
      },
    ];

    // Pick the group exceeding its ideal share by the widest margin
    const worst = groups.sort((a, b) => b.sec / total - b.targetShare - (a.sec / total - a.targetShare))[0];

    return {
      stages,
      rotations,
      bottleneckMode: worst.mode,
      bottleneckLabel: worst.label,
      bottleneckDetail: worst.detail,
    };
  }
}

const PHASE_COLORS: Record<CfopPhaseKey, string> = {
  cross: '#22d3ee',
  f2l1: '#34d399',
  f2l2: '#10b981',
  f2l3: '#059669',
  f2l4: '#047857',
  oll: '#fbbf24',
  pll: '#a78bfa',
};

export function renderCfopBreakdownHTML(stages: CfopStageSplit[], compact = false): string {
  if (!stages || stages.length === 0) return '';
  const total = Math.max(0.01, stages.reduce((sum, s) => sum + s.totalSec, 0));

  const bar = stages
    .filter((s) => s.totalSec > 0)
    .map((s) => {
      const pct = ((s.totalSec / total) * 100).toFixed(1);
      return `<span class="cfop-seg" style="width:${pct}%;background:${PHASE_COLORS[s.key]}" title="${s.label}: ${s.totalSec.toFixed(2)}s (${s.moves}m)"></span>`;
    })
    .join('');

  if (compact) {
    return `<div class="cfop-bar compact">${bar}</div>`;
  }

  const rows = stages
    .map(
      (s) => `
        <div class="cfop-row">
          <span class="cfop-phase"><i style="background:${PHASE_COLORS[s.key]}"></i>${s.label}${s.note ? ` <em class="cfop-note">${s.note}</em>` : ''}</span>
          <strong>${s.totalSec.toFixed(2)}s</strong>
          <span class="muted">${s.recogSec > 0 ? `${s.recogSec.toFixed(2)}s` : '—'}</span>
          <span class="muted">${s.execSec > 0 ? `${s.execSec.toFixed(2)}s` : '—'}</span>
          <span>${s.moves}m</span>
          <span class="muted">${s.tps > 0 ? s.tps.toFixed(1) : '—'}</span>
        </div>
      `
    )
    .join('');

  return `
    <div class="cfop-bar">${bar}</div>
    <div class="cfop-table">
      <div class="cfop-row cfop-head-row">
        <span>Stage</span><span>Total</span><span>Recog</span><span>Exec</span><span>Moves</span><span>TPS</span>
      </div>
      ${rows}
    </div>
  `;
}
