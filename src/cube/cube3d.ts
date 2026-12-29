import * as THREE from 'three';
import { applyMove } from './cubeEngine';
import type { SlotKey, TrainerMode } from './goalDetectors';
import type { TargetSlotOption } from './xcrossGen';
import type { ColorPalette } from './statsStore';

// Standard WCA vs. Colorblind-Safe High-Contrast UV-coated palettes
const PALETTE_HEX: Record<ColorPalette, Record<string, number>> = {
  standard: {
    U: 0xf4f7fb, // Crisp white
    D: 0xffd500, // Fluorescent yellow
    F: 0x00c853, // Emerald green
    B: 0x1565ff, // Cobalt blue
    R: 0xe62020, // Crimson red
    L: 0xff6d00, // Tangerine orange
  },
  'high-contrast': {
    U: 0xffffff, // Pure white
    D: 0xffe600, // Bright lemon yellow
    F: 0x00d9b8, // High-luminance teal-mint (distinct from red/orange)
    B: 0x1e40af, // Deep royal indigo-blue
    R: 0xe11d74, // Vivid magenta-crimson (distinct from green/orange)
    L: 0xff8c00, // Saturated amber-orange
  },
};

const DIM_HEX = 0x1a2232;
const PLASTIC_HEX = 0x0b0e14;

interface StickerRef {
  mesh: THREE.Mesh;
  mat: THREE.MeshPhysicalMaterial;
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

function createRoundedRectShape(halfSize: number, radius: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -halfSize;
  const y = -halfSize;
  const w = halfSize * 2;
  const h = halfSize * 2;
  const r = Math.min(radius, halfSize * 0.9);
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

// Procedural studio softbox environment so UV-coated tiles & beveled plastic catch realistic highlights
function createStudioEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b101b);

  const addSoftbox = (
    w: number,
    h: number,
    color: number,
    intensity: number,
    pos: [number, number, number],
    lookAt: [number, number, number] = [0, 0, 0]
  ) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(...pos);
    mesh.lookAt(...lookAt);
    envScene.add(mesh);
  };

  // Overhead studio softbox (main glossy reflection strip)
  addSoftbox(10, 6, 0xffffff, 2.2, [0, 8, 3]);
  // Left warm fill panel
  addSoftbox(7, 7, 0xfff3e0, 1.35, [-8, 3, 5]);
  // Right cool cyan rim panel (signature CubeStation / flagship aesthetic)
  addSoftbox(7, 7, 0x7dd3fc, 1.6, [8, 2, 4]);
  // Front-top gentle specular catchlight
  addSoftbox(5, 3, 0xe0f2fe, 1.1, [0, 4, 9]);
  // Subtle under-bounce
  addSoftbox(9, 9, 0x1e293b, 0.9, [0, -8, 0]);

  const rt = pmrem.fromScene(envScene, 0.045);
  pmrem.dispose();
  return rt.texture;
}

export class SmartCube3D {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private cubeRoot: THREE.Group;
  private pivot: THREE.Group;
  private cubies: CubieData[] = [];
  private resizeObserver: ResizeObserver;

  // Gyroscope & Orbit state
  public gyroEnabled = true;
  private homeQInv: THREE.Quaternion | null = null;
  private lastMappedGyroQ: THREE.Quaternion | null = null;
  private targetQ = new THREE.Quaternion();
  private defaultQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.46, -0.58, 0, 'YXZ'));
  private twoSidedQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.56, -0.785, 0, 'YXZ'));
  private twoSidedLocked = false;

  private dragging = false;
  private lastPointer = { x: 0, y: 0 };

  // Turn animation & replay state
  private anim: {
    axis: 'x' | 'y' | 'z';
    targetAngle: number;
    start: number;
    duration: number;
    cubies: CubieData[];
    onDone: () => void;
  } | null = null;

  private replayToken = 0;
  private isReplaying = false;

  private lastFacelets = '';
  private mode: TrainerMode = 'xcross';
  private targetSlot: TargetSlotOption = 'FR';
  private palette: ColorPalette = 'standard';
  private clockStart = performance.now();

  constructor(container: HTMLElement) {
    this.container = container;
    const width = container.clientWidth || 360;
    const height = container.clientHeight || 340;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 100);
    this.camera.position.set(0, 0.15, 8.6);
    this.camera.lookAt(0, 0, 0);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    // Studio HDR-like environment reflections
    this.scene.environment = createStudioEnvMap(this.renderer);

    // Sculpted 3-point studio lighting
    this.scene.add(new THREE.HemisphereLight(0xf1f5f9, 0x0f172a, 0.55));

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(5.5, 9, 7.5);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
    rimLight.position.set(-7, 4, -5);
    this.scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xfff7ed, 0.4);
    fillLight.position.set(-5, -4, 6);
    this.scene.add(fillLight);

    this.cubeRoot = new THREE.Group();
    this.cubeRoot.quaternion.copy(this.defaultQ);
    this.targetQ.copy(this.defaultQ);
    this.scene.add(this.cubeRoot);

    // Dark internal core sphere prevents hollow gaps when turning faces
    const coreGeo = new THREE.SphereGeometry(1.16, 28, 28);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x07090e,
      roughness: 0.6,
      metalness: 0.25,
    });
    this.cubeRoot.add(new THREE.Mesh(coreGeo, coreMat));

    this.pivot = new THREE.Group();
    this.cubeRoot.add(this.pivot);

    this.buildCubies();
    this.bindPointerDrag(this.renderer.domElement);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.loop();
  }

  public refreshSize() { this.handleResize(); }

  private handleResize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w < 10 || h < 10) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private buildCubies() {
    // Smoothly beveled rounded cubie plastic body (0.962 outer size)
    const bodyShape = createRoundedRectShape(0.405, 0.095);
    const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
      depth: 0.81,
      bevelEnabled: true,
      bevelSegments: 4,
      steps: 1,
      bevelSize: 0.076,
      bevelThickness: 0.076,
      curveSegments: 8,
    });
    bodyGeo.center();

    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: PLASTIC_HEX,
      roughness: 0.36,
      metalness: 0.08,
      clearcoat: 0.45,
      clearcoatRoughness: 0.28,
      envMapIntensity: 1.0,
    });

    // Florian-rounded extruded UV-coated speedcube tiles
    const tileShape = createRoundedRectShape(0.382, 0.125);
    const tileGeo = new THREE.ExtrudeGeometry(tileShape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelSegments: 4,
      steps: 1,
      bevelSize: 0.024,
      bevelThickness: 0.022,
      curveSegments: 10,
    });
    tileGeo.center();

    // Subtle recessed metallic ring for center caps
    const capRingGeo = new THREE.RingGeometry(0.14, 0.165, 32);
    const capRingMat = new THREE.MeshBasicMaterial({
      color: 0x0f172a,
      transparent: true,
      opacity: 0.18,
    });

    const offset = 0.472;

    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        for (let z = -1; z <= 1; z++) {
          if (x === 0 && y === 0 && z === 0) continue; // Skip invisible core cubie

          const group = new THREE.Group();
          group.position.set(x, y, z);
          group.add(new THREE.Mesh(bodyGeo, bodyMat));

          const isCenter = Math.abs(x) + Math.abs(y) + Math.abs(z) === 1;
          const stickers: StickerRef[] = [];

          const addSticker = (
            face: 'U' | 'R' | 'F' | 'D' | 'L' | 'B',
            pos: [number, number, number],
            rot: [number, number, number]
          ) => {
            const mat = new THREE.MeshPhysicalMaterial({
              color: 0xffffff,
              roughness: 0.13,
              metalness: 0.02,
              clearcoat: 1.0,
              clearcoatRoughness: 0.045,
              reflectivity: 0.95,
              envMapIntensity: 1.35,
            });
            const mesh = new THREE.Mesh(tileGeo, mat);
            mesh.position.set(...pos);
            mesh.rotation.set(...rot);

            if (isCenter) {
              const ring = new THREE.Mesh(capRingGeo, capRingMat);
              ring.position.z = 0.03;
              mesh.add(ring);
            }

            group.add(mesh);
            stickers.push({ mesh, mat, faceletIdx: getFaceletIdx(face, x, y, z) });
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
      if (this.twoSidedLocked) return;
      this.dragging = true;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.dragging || this.twoSidedLocked) return;
      const dx = (e.clientX - this.lastPointer.x) * 0.0095;
      const dy = (e.clientY - this.lastPointer.y) * 0.0095;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dx);
      const qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), dy);
      this.targetQ.premultiply(qy).premultiply(qx);
    });
    const endDrag = () => {
      this.dragging = false;
    };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);
  }

  public setDisplayMode(mode: TrainerMode, targetSlot: TargetSlotOption) {
    this.mode = mode;
    this.targetSlot = targetSlot;
    if (this.lastFacelets && !this.isReplaying) this.setFacelets(this.lastFacelets);
  }

  public setColorPalette(palette: ColorPalette) {
    this.palette = palette;
    if (this.lastFacelets && !this.isReplaying) this.setFacelets(this.lastFacelets);
  }

  public applyGyroQuaternion(q: { x: number; y: number; z: number; w: number }) {
    const mapped = new THREE.Quaternion(q.x, q.z, -q.y, q.w).normalize();
    this.lastMappedGyroQ = mapped;
    if (!this.gyroEnabled || this.dragging || this.twoSidedLocked) return;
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
    if (!enabled && !this.twoSidedLocked) this.targetQ.copy(this.defaultQ);
  }

  public setTwoSidedLock(locked: boolean) {
    this.twoSidedLocked = locked;
    if (locked) {
      this.dragging = false;
      this.targetQ.copy(this.twoSidedQ);
    } else if (!this.gyroEnabled) {
      this.targetQ.copy(this.defaultQ);
    }
  }

  private isCubieRelevant(colors: string[], f: string): 'all' | 'top-only' | 'dim' {
    if (this.mode === 'full' || this.mode === 'll' || this.mode === 'pll' || this.mode === 'zbll') return 'all';
    if (colors.length <= 1) return 'all';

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

    if (this.mode === 'cross') {
      return hasD && colors.length === 2 ? 'all' : 'dim';
    }

    if (this.mode === 'f2l') {
      return hasU ? 'dim' : 'all';
    }

    if (this.mode === 'zbls') {
      if (!hasU) return 'all';
      return colors.length === 2 ? 'top-only' : 'dim';
    }

    if (hasD && colors.length === 2) return 'all';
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

  private applyStickerColors(orientedFacelets: string) {
    if (orientedFacelets.length !== 54) return;
    const cU = orientedFacelets[4];

    for (const cubie of this.cubies) {
      const colors = cubie.stickers.map((s) => orientedFacelets[s.faceletIdx]);
      const vis = this.isCubieRelevant(colors, orientedFacelets);

      for (const s of cubie.stickers) {
        const ch = orientedFacelets[s.faceletIdx];
        const showColor = vis === 'all' || (vis === 'top-only' && ch === cU);

        if (showColor) {
          s.mat.color.setHex(PALETTE_HEX[this.palette][ch] ?? 0x888888);
          s.mat.roughness = 0.13;
          s.mat.clearcoat = 1.0;
          s.mat.clearcoatRoughness = 0.045;
          s.mat.envMapIntensity = 1.35;
        } else {
          // Smoked obsidian finish for inactive pieces
          s.mat.color.setHex(DIM_HEX);
          s.mat.roughness = 0.42;
          s.mat.clearcoat = 0.35;
          s.mat.clearcoatRoughness = 0.3;
          s.mat.envMapIntensity = 0.6;
        }
      }
    }
  }

  public setFacelets(orientedFacelets: string) {
    this.lastFacelets = orientedFacelets;
    if (this.isReplaying) return;
    this.applyStickerColors(orientedFacelets);
  }

  public cancelReplay() {
    if (!this.isReplaying) return;
    this.replayToken++;
    this.isReplaying = false;
    this.finishAnimImmediate();
    if (this.lastFacelets) this.applyStickerColors(this.lastFacelets);
  }

  public async replaySolve(
    startOrientedFacelets: string,
    moves: string[],
    onStep?: (index: number) => void,
    stepMs = 210
  ): Promise<void> {
    const token = ++this.replayToken;
    this.isReplaying = true;
    this.finishAnimImmediate();

    let state = startOrientedFacelets;
    this.applyStickerColors(state);
    await new Promise((r) => setTimeout(r, 260));

    const animDur = Math.max(95, Math.round(stepMs * 0.76));
    for (let i = 0; i < moves.length; i++) {
      if (token !== this.replayToken) return;
      const mv = moves[i];
      if (onStep) onStep(i);
      const nextState = applyMove(state, mv);
      this.startTurnAnimation(mv, nextState, animDur);
      state = nextState;
      await new Promise((r) => setTimeout(r, stepMs));
    }

    if (token !== this.replayToken) return;
    await new Promise((r) => setTimeout(r, 650));
    if (token !== this.replayToken) return;
    this.isReplaying = false;
    if (this.lastFacelets) this.applyStickerColors(this.lastFacelets);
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

  private startTurnAnimation(displayMove: string, nextOrientedFacelets: string, duration = 70) {
    this.finishAnimImmediate();
    const face = displayMove[0];
    const suffix = displayMove.slice(1);
    const mult = suffix === "'" ? -1 : suffix === '2' ? 2 : 1;

    const spec: Record<string, { axis: 'x' | 'y' | 'z'; layers: number[]; dir: number }> = {
      U: { axis: 'y', layers: [1], dir: -1 },
      D: { axis: 'y', layers: [-1], dir: 1 },
      R: { axis: 'x', layers: [1], dir: -1 },
      L: { axis: 'x', layers: [-1], dir: 1 },
      F: { axis: 'z', layers: [1], dir: -1 },
      B: { axis: 'z', layers: [-1], dir: 1 },
      u: { axis: 'y', layers: [0, 1], dir: -1 },
      d: { axis: 'y', layers: [-1, 0], dir: 1 },
      r: { axis: 'x', layers: [0, 1], dir: -1 },
      l: { axis: 'x', layers: [-1, 0], dir: 1 },
      f: { axis: 'z', layers: [0, 1], dir: -1 },
      b: { axis: 'z', layers: [-1, 0], dir: 1 },
      M: { axis: 'x', layers: [0], dir: 1 },
      E: { axis: 'y', layers: [0], dir: 1 },
      S: { axis: 'z', layers: [0], dir: -1 },
      x: { axis: 'x', layers: [-1, 0, 1], dir: -1 },
      y: { axis: 'y', layers: [-1, 0, 1], dir: -1 },
      z: { axis: 'z', layers: [-1, 0, 1], dir: -1 },
    };

    const cfg = spec[face];
    if (!cfg) {
      this.applyStickerColors(nextOrientedFacelets);
      return;
    }

    const active = this.cubies.filter((c) => cfg.layers.includes(c[cfg.axis]));
    this.pivot.rotation.set(0, 0, 0);
    for (const c of active) this.pivot.add(c.group);

    this.anim = {
      axis: cfg.axis,
      targetAngle: cfg.dir * mult * (Math.PI / 2),
      start: performance.now(),
      duration,
      cubies: active,
      onDone: () => this.applyStickerColors(nextOrientedFacelets),
    };
  }

  public animateMove(displayMove: string, nextOrientedFacelets: string) {
    this.lastFacelets = nextOrientedFacelets;
    if (this.isReplaying) this.cancelReplay();
    this.startTurnAnimation(displayMove, nextOrientedFacelets, 68);
  }

  private loop = () => {
    requestAnimationFrame(this.loop);

    this.cubeRoot.quaternion.slerp(this.targetQ, 0.28);

    // Subtle luxury levitation when gyro is idle
    const tSec = (performance.now() - this.clockStart) / 1000;
    this.cubeRoot.position.y = Math.sin(tSec * 1.6) * 0.055;

    if (this.anim) {
      const t = Math.min(1, (performance.now() - this.anim.start) / this.anim.duration);
      const eased = 1 - Math.pow(1 - t, 3);
      this.pivot.rotation[this.anim.axis] = this.anim.targetAngle * eased;
      if (t >= 1) this.finishAnimImmediate();
    }

    this.renderer.render(this.scene, this.camera);
  };
}
