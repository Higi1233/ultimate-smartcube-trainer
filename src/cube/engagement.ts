import type { SolveRecord } from './statsStore';

export interface RankInfo {
  level: number;
  title: string;
  xp: number;
  nextLevelXp: number;
  progressPct: number;
  streakDays: number;
  todayCount: number;
}

const RANK_TIERS = [
  { minXp: 0, title: 'Cube Initiate' },
  { minXp: 150, title: 'Cross Architect' },
  { minXp: 400, title: 'F2L Tactician' },
  { minXp: 850, title: 'Lookahead Specialist' },
  { minXp: 1600, title: 'LL Virtuoso' },
  { minXp: 3000, title: 'ZB Grandmaster' },
  { minXp: 5500, title: 'World-Class Cubist' },
];

function localDayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function calculateSolveXp(rec: SolveRecord): number {
  let xp = 12;
  if (rec.pauses === 0) xp += 5;
  if (rec.mode === 'xcross' && rec.targetDepth && rec.moves.length <= rec.targetDepth) xp += 10;
  if (rec.tps >= 4.0) xp += 5;
  return xp;
}

export function computeEngagement(records: SolveRecord[]): RankInfo {
  const totalXp = records.reduce((sum, r) => sum + calculateSolveXp(r), 0);

  let tierIdx = 0;
  for (let i = 0; i < RANK_TIERS.length; i++) {
    if (totalXp >= RANK_TIERS[i].minXp) tierIdx = i;
  }
  const curTier = RANK_TIERS[tierIdx];
  const nextTier = RANK_TIERS[tierIdx + 1];
  const span = nextTier ? nextTier.minXp - curTier.minXp : 1000;
  const into = totalXp - curTier.minXp;
  const progressPct = nextTier ? Math.min(100, Math.round((into / span) * 100)) : 100;

  const daySet = new Set<string>();
  const todayKey = localDayKey(Date.now());
  let todayCount = 0;

  for (const r of records) {
    const key = localDayKey(r.ts);
    daySet.add(key);
    if (key === todayKey) todayCount++;
  }

  let streakDays = 0;
  const cursor = new Date();
  // If user hasn't solved yet today, check if yesterday's streak is still active
  if (!daySet.has(localDayKey(cursor.getTime()))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (daySet.has(localDayKey(cursor.getTime()))) {
    streakDays++;
    cursor.setDate(cursor.getDate() - 1);
  }

  return {
    level: tierIdx + 1,
    title: curTier.title,
    xp: totalXp,
    nextLevelXp: nextTier ? nextTier.minXp : totalXp,
    progressPct,
    streakDays,
    todayCount,
  };
}

export function renderTrendChartSVG(records: SolveRecord[]): string {
  const recent = records.slice(0, 24).reverse();
  if (recent.length < 2) {
    return `<div class="chart-empty">Complete at least 2 solves in this mode to plot your speed trend.</div>`;
  }

  const w = 680;
  const h = 165;
  const padX = 28;
  const padY = 20;
  const times = recent.map((r) => r.headlineSec);
  const minT = Math.min(...times);
  const maxT = Math.max(...times);
  const range = Math.max(0.2, maxT - minT);

  const pts = recent.map((r, i) => {
    const x = padX + (i / (recent.length - 1)) * (w - padX * 2);
    const y = h - padY - ((r.headlineSec - minT) / range) * (h - padY * 2);
    return { x, y, r };
  });

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${h - padY} L${pts[0].x.toFixed(1)},${h - padY} Z`;

  const circles = pts
    .map(
      (p) =>
        `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.6" fill="#22d3ee" stroke="#070a11" stroke-width="1.6"><title>${p.r.caseName}: ${p.r.headlineSec.toFixed(2)}s (${p.r.moves.length}m)</title></circle>`
    )
    .join('');

  return `
    <svg viewBox="0 0 ${w} ${h}" class="trend-svg" preserveAspectRatio="none">
      <defs>
        <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="#22d3ee" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <line x1="${padX}" y1="${padY}" x2="${w - padX}" y2="${padY}" stroke="rgba(148,163,184,0.12)" stroke-dasharray="4 4"/>
      <line x1="${padX}" y1="${h - padY}" x2="${w - padX}" y2="${h - padY}" stroke="rgba(148,163,184,0.12)"/>
      <text x="${padX}" y="${padY - 6}" fill="#8a9ab5" font-size="10" font-family="monospace">${maxT.toFixed(2)}s</text>
      <text x="${padX}" y="${h - 4}" fill="#34d399" font-size="10" font-family="monospace">Best ${minT.toFixed(2)}s</text>
      <path d="${areaPath}" fill="url(#trendFill)"/>
      <path d="${linePath}" fill="none" stroke="#22d3ee" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
      ${circles}
    </svg>
  `;
}

// Lightweight zero-dependency celebration burst on PB / Optimal XCross / Daily Goal Hit
export function triggerCelebrationBurst() {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:9999;';
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return;
  }

  const colors = ['#22d3ee', '#34d399', '#fbbf24', '#38bdf8', '#f472b6'];
  const particles = Array.from({ length: 48 }, () => {
    const angle = Math.random() * Math.PI * 2;
    const speed = 3 + Math.random() * 6.5;
    return {
      x: canvas.width * 0.5,
      y: canvas.height * 0.42,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 2.2,
      size: 3 + Math.random() * 4,
      color: colors[Math.floor(Math.random() * colors.length)],
      alpha: 1,
    };
  });

  const start = performance.now();
  const step = () => {
    const elapsed = performance.now() - start;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.16;
      p.alpha = Math.max(0, 1 - elapsed / 1100);
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    if (elapsed < 1150) requestAnimationFrame(step);
    else canvas.remove();
  };
  requestAnimationFrame(step);
}
