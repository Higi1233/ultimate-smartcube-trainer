import {
  getOrientedFacelets,
  pushCompressedMove,
  type OrientationMode,
} from './cubeEngine';
import { isF2LSolved, isLLPermuted, isOLLSolved } from './goalDetectors';

export interface LlTransitionSplit {
  ollName: string;
  pllName: string;
  ollRecogSec: number;
  ollExecSec: number;
  ollMoves: number;
  transitionMs: number;
  pllExecSec: number;
  pllMoves: number;
  aufMove?: string;
  aufMs?: number;
  pllSkip?: boolean;
}

export class LlTransitionTracker {
  private active = false;
  private ollName = '';
  private pllName = '';
  private readyAt = 0;
  private firstMoveAt = 0;
  private ollDoneTs = 0;
  private pllFirstMoveTs = 0;
  private permDoneTs = 0;
  private ollMovesList: string[] = [];
  private pllMovesList: string[] = [];
  private ollFinished = false;
  private permDoneBeforeAuf = false;

  public reset() {
    this.active = false;
    this.ollName = '';
    this.pllName = '';
    this.readyAt = 0;
    this.firstMoveAt = 0;
    this.ollDoneTs = 0;
    this.pllFirstMoveTs = 0;
    this.permDoneTs = 0;
    this.ollMovesList = [];
    this.pllMovesList = [];
    this.ollFinished = false;
    this.permDoneBeforeAuf = false;
  }

  public start(readyAt: number, firstMoveAt: number, ollName: string, pllName: string) {
    this.reset();
    this.active = true;
    this.readyAt = readyAt;
    this.firstMoveAt = firstMoveAt;
    this.ollName = ollName;
    this.pllName = pllName;
  }

  public onTurn(
    hardwareFacelets: string,
    orientation: OrientationMode,
    displayMove: string,
    turnTs: number
  ) {
    if (!this.active) return;

    const candidates = getOrientedFacelets(hardwareFacelets, orientation, true);

    if (!this.ollFinished) {
      this.ollMovesList = pushCompressedMove(this.ollMovesList, displayMove);
      const ollSolved = candidates.some((f) => isF2LSolved(f) && isOLLSolved(f));
      if (ollSolved) {
        this.ollFinished = true;
        this.ollDoneTs = turnTs;
      }
      return;
    }

    if (this.pllFirstMoveTs === 0) {
      this.pllFirstMoveTs = turnTs;
    }
    this.pllMovesList = pushCompressedMove(this.pllMovesList, displayMove);

    if (!this.permDoneBeforeAuf) {
      const permOnly = candidates.some((f) => isF2LSolved(f) && isLLPermuted(f, false));
      const permAndAuf = candidates.some((f) => isF2LSolved(f) && isLLPermuted(f, true));
      if (permOnly && !permAndAuf) {
        this.permDoneBeforeAuf = true;
        this.permDoneTs = turnTs;
      }
    }
  }

  public finalize(endTs: number): LlTransitionSplit {
    this.active = false;
    const ollRecogSec = Math.max(0, (this.firstMoveAt - this.readyAt) / 1000);
    const effectiveOllEnd = this.ollDoneTs > 0 ? this.ollDoneTs : endTs;
    const ollExecSec = Math.max(0.01, (effectiveOllEnd - this.firstMoveAt) / 1000);

    const pllSkip = this.pllMovesList.length === 0;
    const transitionMs =
      !pllSkip && this.pllFirstMoveTs > 0
        ? Math.max(0, Math.round(this.pllFirstMoveTs - effectiveOllEnd))
        : 0;
    const pllExecSec =
      !pllSkip && this.pllFirstMoveTs > 0
        ? Math.max(0.01, (endTs - this.pllFirstMoveTs) / 1000)
        : 0;

    let aufMove: string | undefined;
    let aufMs: number | undefined;
    const lastPllMove = this.pllMovesList[this.pllMovesList.length - 1];
    if (this.permDoneBeforeAuf && lastPllMove && lastPllMove.startsWith('U')) {
      aufMove = lastPllMove;
      aufMs = Math.max(0, Math.round(endTs - this.permDoneTs));
    }

    return {
      ollName: this.ollName,
      pllName: this.pllName,
      ollRecogSec,
      ollExecSec,
      ollMoves: this.ollMovesList.length,
      transitionMs,
      pllExecSec,
      pllMoves: this.pllMovesList.length,
      aufMove,
      aufMs,
      pllSkip,
    };
  }
}

export function getLlAdvice(split: LlTransitionSplit): string {
  if (split.pllSkip) return 'PLL Skip! Clean OLL finish.';
  if (split.transitionMs >= 450) {
    return `Transition stall (${split.transitionMs}ms) — look ahead to PLL blocks during your final 2 OLL turns.`;
  }
  if (typeof split.aufMs === 'number' && split.aufMs >= 260) {
    return `Post-AUF hesitation (${split.aufMove} · ${split.aufMs}ms) — pre-predict final U alignment before ending PLL.`;
  }
  if (split.ollRecogSec >= 1.2) {
    return `OLL recognition took ${split.ollRecogSec.toFixed(2)}s — try 2-Sided Flash Mode at 400ms.`;
  }
  return `Crisp ${split.transitionMs}ms OLL→PLL handoff — tournament-grade flow!`;
}

export function renderLlSplitHTML(split: LlTransitionSplit, compact = false): string {
  const transSec = split.transitionMs / 1000;
  const aufSec = (split.aufMs ?? 0) / 1000;
  const pllCoreSec = Math.max(0, split.pllExecSec - aufSec);
  const total = Math.max(0.05, split.ollExecSec + transSec + pllCoreSec + aufSec);

  const pOll = ((split.ollExecSec / total) * 100).toFixed(1);
  const pTrans = ((transSec / total) * 100).toFixed(1);
  const pPll = ((pllCoreSec / total) * 100).toFixed(1);
  const pAuf = ((aufSec / total) * 100).toFixed(1);

  const bar = `
    <div class="ll-bar ${compact ? 'compact' : ''}">
      <span class="ll-seg seg-oll" style="width:${pOll}%" title="OLL Exec: ${split.ollExecSec.toFixed(2)}s (${split.ollMoves}m)"></span>
      ${transSec > 0 ? `<span class="ll-seg seg-trans" style="width:${pTrans}%" title="OLL→PLL Pause: ${split.transitionMs}ms"></span>` : ''}
      ${pllCoreSec > 0 ? `<span class="ll-seg seg-pll" style="width:${pPll}%" title="PLL Exec: ${pllCoreSec.toFixed(2)}s (${split.pllMoves}m)"></span>` : ''}
      ${aufSec > 0 ? `<span class="ll-seg seg-auf" style="width:${pAuf}%" title="Post-AUF ${split.aufMove}: ${split.aufMs}ms"></span>` : ''}
    </div>
  `;

  if (compact) return bar;

  const transCls = split.transitionMs >= 450 ? 'bad' : split.transitionMs >= 260 ? 'warn' : 'good';
  const aufText =
    typeof split.aufMs === 'number' && split.aufMove
      ? `${split.aufMove} · ${split.aufMs}ms`
      : 'Skip ✓';
  const aufCls =
    typeof split.aufMs === 'number'
      ? split.aufMs >= 300
        ? 'bad'
        : split.aufMs >= 160
        ? 'warn'
        : 'good'
      : 'good';

  return `
    ${bar}
    <div class="ll-grid">
      <div><span>OLL Recog</span><strong>${split.ollRecogSec.toFixed(2)}s</strong></div>
      <div><span>OLL Exec</span><strong>${split.ollExecSec.toFixed(2)}s <em>${split.ollMoves}m</em></strong></div>
      <div class="${transCls}"><span>OLL→PLL Pause</span><strong>${split.transitionMs}ms</strong></div>
      <div><span>PLL Exec</span><strong>${split.pllSkip ? 'Skip' : `${split.pllExecSec.toFixed(2)}s <em>${split.pllMoves}m</em>`}</strong></div>
      <div class="${aufCls}"><span>Post-AUF</span><strong>${aufText}</strong></div>
    </div>
  `;
}
