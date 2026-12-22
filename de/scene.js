import * as THREE from 'three';
import { RoundedBoxGeometry } from './vendor/RoundedBoxGeometry.js';

const PIPS = { 1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [0, 2], [2, 0], [2, 2]], 5: [[0, 0], [0, 2], [1, 1], [2, 0], [2, 2]], 6: [[0, 0], [0, 1], [0, 2], [2, 0], [2, 1], [2, 2]] };
function faceTexture(n) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#f6efe0'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = n === 1 || n === 4 ? '#c8281e' : '#1d1a17';
  for (const [i, j] of PIPS[n]) { g.beginPath(); g.arc(30 + i * 34, 30 + j * 34, n === 1 ? 19 : 12, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/** Vue 3D du gobelet. opaque = true : le « vrai » gobelet de la démo. */
export class CupScene {
  constructor(host, cfg, opaque = false) {
    this.host = host; this.opaque = opaque;
    const r = this.r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    host.append(r.domElement);
    const s = this.s = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(32, 1, 0.01, 5);
    s.add(new THREE.HemisphereLight(0xfff4dd, 0x18382a, 1.6));
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.6); sun.position.set(-0.25, 0.5, 0.3); sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -.25, right: .25, top: .25, bottom: -.25, near: .1, far: 1.2 }); sun.shadow.bias = -0.0005; sun.shadow.radius = 4;
    s.add(sun);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.ShadowMaterial({ opacity: 0.38 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; s.add(floor);
    const D = cfg.die;
    this.mats = [1, 6, 2, 5, 3, 4].map((n) => new THREE.MeshStandardMaterial({ map: faceTexture(n), roughness: 0.35 }));
    this.geo = new RoundedBoxGeometry(D, D, D, 4, D * 0.13);
    this.die = new THREE.Mesh(this.geo, this.mats); this.die.castShadow = true; s.add(this.die);
    this.ghosts = opaque ? [] : Array.from({ length: 14 }, () => {
      const g = new THREE.Mesh(new THREE.BoxGeometry(D * .96, D * .96, D * .96), new THREE.MeshBasicMaterial({ color: 0xf6efe0, transparent: true, opacity: 0.07, depthWrite: false })); s.add(g); return g;
    });
    this.cup = new THREE.Group(); this.setCup(cfg);
    s.add(this.cup);
    new ResizeObserver(() => this.fit()).observe(host); this.fit();
  }
  /** Reconstruit le gobelet aux dimensions mesurées à l'image. */
  setCup(cfg) {
    const H = cfg.height, opaque = this.opaque;
    this.cup.children.forEach((m) => { m.geometry.dispose(); m.material.dispose(); }); this.cup.clear();
    const T = 0.0015, pts = [[cfg.rOpen + T, 0], [cfg.rOpen + T * 2.4, .003], [cfg.rOpen + T, .006], [cfg.rBase + T, H], [cfg.rBase - .002, H + .003], [0, H + .003]].map((p) => new THREE.Vector2(...p));
    const shell = new THREE.Mesh(new THREE.LatheGeometry(pts, 72), opaque
      ? new THREE.MeshStandardMaterial({ color: 0x9e2219, roughness: 0.42, side: THREE.DoubleSide })
      : new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, roughness: 0.08, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }));
    shell.castShadow = opaque; this.cup.add(shell);
    for (const y of [.004, H]) { const R = y < .01 ? cfg.rOpen : cfg.rBase; const ring = new THREE.Mesh(new THREE.TorusGeometry(R + T, .0009, 8, 72), new THREE.MeshStandardMaterial({ color: 0xf6efe0, roughness: .4 })); ring.rotation.x = Math.PI / 2; ring.position.y = y; this.cup.add(ring); }
  }
  fit() {
    const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1; this.r.setSize(w, h);
    const c = this.cam; c.aspect = w / h; const dist = Math.max(0.36, 0.40 / c.aspect * 0.9);
    c.position.set(0, dist * .5, dist); c.lookAt(0, .036, 0); c.updateProjectionMatrix();
  }
  draw(cup, die, parts = [], lift = 0) {
    this.cup.position.set(cup.x, cup.y + lift, 0); this.cup.rotation.z = cup.a + lift * 2; this.cup.visible = lift < .2;
    this.die.visible = !!die;
    if (die) { this.die.position.set(...die.p); this.die.quaternion.set(...die.q); }
    this.ghosts.forEach((g, i) => { const p = parts[Math.floor(i * parts.length / this.ghosts.length)]; g.visible = !!p; if (p) { g.position.set(...p.p); g.quaternion.set(...p.q); } });
    this.r.render(this.s, this.cam);
  }
}
