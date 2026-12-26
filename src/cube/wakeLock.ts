type WakeLockSentinelLike = {
  released: boolean;
  release: () => Promise<void>;
};

let sentinel: WakeLockSentinelLike | null = null;
let wantActive = false;

async function requestLock() {
  if (!wantActive) return;
  const nav = navigator as Navigator & {
    wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
  };
  if (!nav.wakeLock) return;
  try {
    if (!sentinel || sentinel.released) {
      sentinel = await nav.wakeLock.request('screen');
    }
  } catch {
    // Ignore when tab is backgrounded or low-battery mode blocks wake lock
  }
}

export function syncWakeLock(active: boolean) {
  wantActive = active;
  if (active) {
    void requestLock();
  } else if (sentinel && !sentinel.released) {
    void sentinel.release().catch(() => {});
    sentinel = null;
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wantActive) {
      void requestLock();
    }
  });
}

export function triggerHaptic(pattern: number | number[]) {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore unsupported devices
    }
  }
}
