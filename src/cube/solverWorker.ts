import CubeModule from 'cubejs';

const Cube = (CubeModule as unknown as { default?: typeof CubeModule }).default || CubeModule;

let ready = false;

function invertAlg(alg: string): string {
  return alg
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .reverse()
    .map((m) => (m.endsWith("'") ? m.slice(0, -1) : m.endsWith('2') ? m : `${m}'`))
    .join(' ');
}

function init() {
  if (ready) return;
  Cube.initSolver();
  ready = true;
  self.postMessage({ type: 'READY' });
}

self.onmessage = (e: MessageEvent) => {
  const msg = e.data;
  if (msg.type === 'INIT') {
    init();
    return;
  }

  if (msg.type === 'CHAIN') {
    try {
      init();
      const { id, currentFacelets, targetFacelets } = msg;
      if (currentFacelets === targetFacelets) {
        self.postMessage({ type: 'CHAIN_RESULT', id, alg: '' });
        return;
      }

      const curSolve = Cube.fromString(currentFacelets).solve();
      const targetSolve = Cube.fromString(targetFacelets).solve();

      // delta = target^-1 * cur  =>  delta.solve() takes cur directly to target
      const delta = new Cube();
      delta.move(targetSolve);
      delta.move(invertAlg(curSolve));

      const transition = delta.solve().trim();
      self.postMessage({ type: 'CHAIN_RESULT', id, alg: transition });
    } catch (err) {
      self.postMessage({ type: 'CHAIN_ERROR', id: msg.id, error: String(err) });
    }
  }
};
