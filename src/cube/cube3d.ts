import * as THREE from 'three';
import type { SlotKey, TrainerMode } from './goalDetectors';
import type { TargetSlotOption } from './xcrossGen';

const STICKER_HEX: Record<string, number> = {
  U: 0xf8fafc, // White
  D: 0xfacc15, // Yellow
  F: 0x22c55e, // Green
  B: 0x2563eb, // Blue
  R: 0xef4444, // Red
  L: 0xf97316, // Orange
};

const DIM_HEX = 0x273043;
const PLASTIC_HEX = 0x0b0f17;

interface StickerRef {
  mesh: THREE.Mesh;
  faceletIdx: number;
}

interface CubieData {
  group: THREE.Group;
  x: number;
  y: number;
  z: number;
  stickers: StickerRef[];
}

function getFaceletIdx(face: 'U' | 'R' | 'F' | 'D' | 'L' | 'B', x: number, y: number, z: number): number {
  switch (face) {
    case 'U': return 0 + (z + 1) * 3 + (x + 1);
    case 'R': return 9 + (1 - y) * 3 + (1 - z);
    case 'F': return 18 + (1 - y) * 3 + (x + 1);
    case 'D': return 27 + (1 - z) * 3 + (x + 1);
    case 'L': return 36 + (1 - y) * 3 + (z + 1);
    case 'B': return 45 + (1 - y) * 3 + (1 - x);
  }
}

export class SmartCube3D {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private cubeRoot: THREE.Group;
  private pivot: THREE.Group;
  private cubies: CubieData[] = [];

  // Gyroscope state
  public gyroEnabled = true;
  private homeQInv: THREE.Quaternion | null = null;
  private lastMappedGyroQ: THREE.Quaternion | null = null;
  private targetQ = new THREE.Quaternion();
  private defaultQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.45, -0.58, 0, 'YXZ'));

  // Mouse orbit fallback (when gyro is off)
  private dragging = false;
  private lastPointer = { x: 0, y: 0 };

  // Turn animation state
  private anim: {
    axis: 'x' | 'y' | 'z';
    targetAngle: number;
    start: number;
    duration: number;
    cubies: CubieData[];
    onDone: () => void;
  } | null = null;

  private lastFacelets = '';
  private mode: TrainerMode = 'xcross';
  private targetSlot: TargetSlotOption = 'FR';

  constructor(container: HTMLElement) {
    const width = container.clientWidth || 320;
    const height = container.clientHeight || 300;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    this.camera.position.set(0, 0, 8.2);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.scene.add(new THREE.AmbientLight(0xffffff, 0.9));
    const key = new THREE.DirectionalLight(0xffffff, 0.65);
    key.position.set(5, 8, 7);
    this.scene.add(key);

    this.cubeRoot = new THREE.Group();
    this.cubeRoot.quaternion.copy(this.defaultQ);
    this.targetQ.copy(this.defaultQ);
    this.scene.add(this.cubeRoot);

    this.pivot = new THREE.Group();
    this.cubeRoot.add(this.pivot);

    this.buildCubies();
    this.bindPointerDrag(this.renderer.domElement);
    this.loop();
  }

  private buildCubies() {
    const bodyGeo = new THREE.BoxGeometry(0.95, 0.95, 0.95);
    const bodyMat = new THREE.MeshStandardMaterial({ color: PLASTIC_HEX, roughness: 0.45 });
    const stickerGeo = new THREE.PlaneGeometry(0.8, 0.8);
    const offset = 0.482;

    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        for (let z = -1; z <= 1; z++) {
          const group = new THREE.Group();
          group.position.set(x, y, z);
          group.add(new THREE.Mesh(bodyGeo, bodyMat));

          const stickers: StickerRef[] = [];
          const addSticker = (
            face: 'U' | 'R' | 'F' | 'D' | 'L' | 'B',
            pos: [number, number, number],
            rot: [number, number, number]
          ) => {
            const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 });
            const mesh = new THREE.Mesh(stickerGeo, mat);
            mesh.position.set(...pos);
            mesh.rotation.set(...rot);
            group.add(mesh);
            stickers.push({ mesh, faceletIdx: getFaceletIdx(face, x, y, z) });
          };

          if (y === 1) addSticker('U', [0, offset, 0], [-Math.PI / 2, 0, 0]);
          if (y === -1) addSticker('D', [0, -offset, 0], [Math.PI / 2, 0, 0]);
          if (z === 1) addSticker('F', [0, 0, offset], [0, 0, 0]);
          if (z === -1) addSticker('B', [0, 0, -offset], [0, Math.PI, 0]);
          if (x === 1) addSticker('R', [offset, 0, 0], [0, Math.PI / 2, 0]);
          if (x === -1) addSticker('L', [-offset, 0, 0], [0, -Math.PI / 2, 0]);

          this.cubeRoot.add(group);
          this.cubies.push({ group, x, y, z, stickers });
        }
      }
    }
  }

  private bindPointerDrag(el: HTMLCanvasElement) {
    el.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastPointer = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = (e.clientX - this.lastPointer.x) * 0.01;
      const dy = (e.clientY - this.lastPointer.y) * 0.01;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dx);
      const qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), dy);
      this.targetQ.premultiply(qy).premultiply(qx);
    });
    window.addEventListener('pointerup', () => {
      this.dragging = false;
    });
  }

  public setDisplayMode(mode: TrainerMode, targetSlot: TargetSlotOption) {
    this.mode = mode;
    this.targetSlot = targetSlot;
    if (this.lastFacelets) this.setFacelets(this.lastFacelets);
  }

  public applyGyroQuaternion(q: { x: number; y: number; z: number; w: number }) {
    // Map GAN IMU (Z-up) into Three.js (Y-up)
    const mapped = new THREE.Quaternion(q.x, q.z, -q.y, q.w).normalize();
    this.lastMappedGyroQ = mapped;
    if (!this.gyroEnabled) return;
    if (!this.homeQInv) {
      this.homeQInv = mapped.clone().invert();
    }
    this.targetQ.copy(this.defaultQ).multiply(this.homeQInv).multiply(mapped);
  }

  public recenterGyro() {
    if (this.lastMappedGyroQ) {
      this.homeQInv = this.lastMappedGyroQ.clone().invert();
    } else {
      this.homeQInv = null;
    }
    this.targetQ.copy(this.defaultQ);
  }

  public setGyroEnabled(enabled: boolean) {
    this.gyroEnabled = enabled;
    if (!enabled) this.targetQ.copy(this.defaultQ);
  }

  private isCubieRelevant(colors: string[], f: string): 'all' | 'top-only' | 'dim' {
    if (this.mode === 'pll' || this.mode === 'zbll') return 'all';
    if (colors.length <= 1) return 'all'; // Always keep centers visible

    const cU = f[4];
    const cD = f[31];
    const cF = f[22];
    const cR = f[13];
    const cL = f[40];
    const cB = f[49];

    const hasU = colors.includes(cU);
    const hasD = colors.includes(cD);

    if (this.mode === 'oll') {
      return hasU ? 'top-only' : 'all';
    }

    if (this.mode === 'zbls') {
      if (!hasU) return 'all';
      return colors.length === 2 ? 'top-only' : 'dim';
    }

    // XCross per-slot highlighting
    if (hasD && colors.length === 2) return 'all'; // All 4 cross edges
    if (this.targetSlot === 'ANY') {
      return hasU ? 'dim' : 'all';
    }

    const slotSides: Record<SlotKey, [string, string]> = {
      FR: [cF, cR],
      FL: [cF, cL],
      BR: [cB, cR],
      BL: [cB, cL],
    };
    const [s1, s2] = slotSides[this.targetSlot];
    const matchesPairSides = colors.includes(s1) && colors.includes(s2);
    if (matchesPairSides && (colors.length === 2 || hasD)) return 'all';

    return 'dim';
  }

  public setFacelets(orientedFacelets: string) {
    this.lastFacelets = orientedFacelets;
    if (orientedFacelets.length !== 54) return;
    const cU = orientedFacelets[4];

    for (const cubie of this.cubies) {
      const colors = cubie.stickers.map((s) => orientedFacelets[s.faceletIdx]);
      const vis = this.isCubieRelevant(colors, orientedFacelets);

      for (const s of cubie.stickers) {
        const ch = orientedFacelets[s.faceletIdx];
        const showColor =
          vis === 'all' || (vis === 'top-only' && ch === cU);
        const hex = showColor ? (STICKER_HEX[ch] ?? 0x888888) : DIM_HEX;
        (s.mesh.material as THREE.MeshStandardMaterial).color.setHex(hex);
      }
    }
  }

  private finishAnimImmediate() {
    if (!this.anim) return;
    const { cubies, onDone } = this.anim;
    this.pivot.rotation.set(0, 0, 0);
    for (const c of cubies) {
      this.cubeRoot.add(c.group);
      c.group.position.set(c.x, c.y, c.z);
      c.group.rotation.set(0, 0, 0);
    }
    this.anim = null;
    onDone();
  }

  public animateMove(displayMove: string, nextOrientedFacelets: string) {
    this.finishAnimImmediate();
    const face = displayMove[0];
    const suffix = displayMove.slice(1);
    const mult = suffix === "'" ? -1 : suffix === '2' ? 2 : 1;

    const spec: Record<string, { axis: 'x' | 'y' | 'z'; layer: number; dir: number }> = {
      U: { axis: 'y', layer: 1, dir: -1 },
      D: { axis: 'y', layer: -1, dir: 1 },
      R: { axis: 'x', layer: 1, dir: -1 },
      L: { axis: 'x', layer: -1, dir: 1 },
      F: { axis: 'z', layer: 1, dir: -1 },
      B: { axis: 'z', layer: -1, dir: 1 },
    };

    const cfg = spec[face];
    if (!cfg) {
      this.setFacelets(nextOrientedFacelets);
      return;
    }

    const active = this.cubies.filter((c) => c[cfg.axis] === cfg.layer);
    this.pivot.rotation.set(0, 0, 0);
    for (const c of active) this.pivot.add(c.group);

    this.anim = {
      axis: cfg.axis,
      targetAngle: cfg.dir * mult * (Math.PI / 2),
      start: performance.now(),
      duration: 85,
      cubies: active,
      onDone: () => this.setFacelets(nextOrientedFacelets),
    };
  }

  private loop = () => {
    requestAnimationFrame(this.loop);

    this.cubeRoot.quaternion.slerp(this.targetQ, 0.28);

    if (this.anim) {
      const t = Math.min(1, (performance.now() - this.anim.start) / this.anim.duration);
      const eased = 1 - Math.pow(1 - t, 3);
      this.pivot.rotation[this.anim.axis] = this.anim.targetAngle * eased;
      if (t >= 1) this.finishAnimImmediate();
    }

    this.renderer.render(this.scene, this.camera);
  };
}
