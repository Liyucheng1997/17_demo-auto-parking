/**
 * 停车场实体模型：像一座剖切开的建筑沙盘。
 * 白色底座四周刻有尺寸标注与轴线，墙体在镜头一侧自动降为剖切线高度。
 * 所有与碰撞有关的构件（墙、柱、绿化带、锥桶）都直接取自 parkingLot 的障碍物多边形。
 */

import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { cylinderX, cylinderZ, matrix, PartBin, softBox } from "../geo/parts.js";
import { COLORS } from "../materials.js";
import { ContactShadow, FlatBuilder, floorTexture, softShadowPlane, textPlane } from "./graphics.js";
import { buildPlanting } from "./plants.js";

const WALL_HIGH = 2.5;
const WALL_LOW = 0.14;
const MARGIN = 3.1;
const SLAB = 0.7;

const std = (o) => new THREE.MeshStandardMaterial(o);

export class LotModel {
  constructor(lot) {
    this.group = new THREE.Group();
    this.lot = lot;
    this.night = 0;
    this.M = {
      plaster: std({ color: 0xd9d9d7, roughness: 0.82 }),
      concrete: std({ color: 0xbcbbb8, roughness: 0.86 }),
      poche: std({ color: 0x2a2c30, roughness: 0.8 }),
      dark: std({ color: 0x1d1f23, roughness: 0.6 }),
      metal: std({ color: 0xc9cdd2, roughness: 0.3, metalness: 0.9 }),
      steel: std({ color: 0x8c9299, roughness: 0.42, metalness: 0.8 }),
      line: std({ color: 0xe2e3e1, roughness: 0.62, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      lineSoft: std({ color: 0xc9ccd0, roughness: 0.7, transparent: true, opacity: 0.5, depthWrite: false }),
      ink: std({ color: 0x55595e, roughness: 0.8 }),
      soil: std({ color: 0x3a332c, roughness: 1 }),
      accent: std({ color: COLORS.accent, roughness: 0.45 }),
      rubber: std({ color: 0x1b1c1e, roughness: 0.85 }),
      cone: std({ color: 0xff5a1f, roughness: 0.5 }),
      white: std({ color: 0xffffff, roughness: 0.5 }),
      led: std({ color: 0xffffff, emissive: 0xf2f6ff, emissiveIntensity: 1 }),
      sign: std({ color: 0x0b5e2f, emissive: 0x22c768, emissiveIntensity: 0.8 }),
      screen: std({ color: 0x0a1522, emissive: 0x3d9bff, emissiveIntensity: 1.1 }),
    };
    this.walls = [];
    this.#base();
    this.#floor();
    this.#walls();
    this.#structure();
    this.#entrance();
    this.#furniture();
    this.#dimensions();
    this.contact = new ContactShadow(lot);
    this.group.add(this.contact.mesh);
    this.cones = new THREE.Group();
    this.group.add(this.cones);
    this.#slotMarks();
    this.#nightLights();
  }

  #mesh(geometry, material, { cast = true, receive = true, parent = this.group, z = 0 } = {}) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.position.z = z;
    parent.add(mesh);
    return mesh;
  }

  #box(x0, y0, z0, x1, y1, z1, material, opt) {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    return this.#mesh(g, material, opt);
  }

  /** 沙盘底座：白色石膏板 + 深色分层剖面 */
  #base() {
    const { width: W, height: H } = this.lot;
    const L = W + MARGIN * 2;
    const D = H + MARGIN * 2;
    const slab = (inset, z0, z1, r, mat) => {
      const g = new RoundedBoxGeometry(L - inset * 2, D - inset * 2, z1 - z0, 4, r);
      g.translate(W / 2, H / 2, (z0 + z1) / 2);
      this.#mesh(g, mat, { cast: false });
    };
    slab(0, -0.34, -0.012, 0.06, this.M.plaster);
    slab(0.16, -0.42, -0.3, 0.02, this.M.poche);
    slab(0.05, -SLAB, -0.4, 0.06, this.M.plaster);
    const shadow = softShadowPlane(L, D, 2.4, 0.34, 0.5);
    shadow.position.set(W / 2 + 0.3, H / 2 - 0.5, -SLAB - 0.01);
    this.group.add(shadow);
    this.baseShadow = shadow;
  }

  #floor() {
    const { width: W, height: H } = this.lot;
    this.M.floor = std({ map: floorTexture(this.lot), roughness: 0.5, metalness: 0.0, envMapIntensity: 0.8 });
    this.#mesh(new THREE.PlaneGeometry(W, H).translate(W / 2, H / 2, 0), this.M.floor, { cast: false });

    const f = new FlatBuilder();
    const { aisle, street } = this.lot.layout;
    for (const s of this.lot.slots) {
      const p = s.polygon.points.map((q) => [q.x, q.y]);
      if (s.type === "perpendicular") {
        // 端部加 T 形头，提示车位开口
        f.line(p[1], p[0]).line(p[3], p[2]);
        const y = s.opening.y;
        const k = Math.sin(s.inward);
        for (const sx of [-1, 1]) f.line([s.opening.x + (sx * s.width) / 2 - 0.22, y + k * 0.05], [s.opening.x + (sx * s.width) / 2 + 0.22, y + k * 0.05]);
      } else {
        for (let i = 0; i < 4; i += 1) f.line(p[i], p[(i + 1) % 4]);
      }
    }
    // 斑马线：主通道 → 电梯厅
    for (let y = 25.5; y < 30.1; y += 0.9) f.rect(42.6, y, 45.4, y + 0.45);
    // 入口停止线
    f.line([1.0, 19.0], [1.0, 24.5], 0.18);
    this.#mesh(f.build(), this.M.line, { cast: false, z: 0.004 });

    const g = new FlatBuilder();
    const midA = (aisle.y0 + aisle.y1) / 2;
    const midS = (street.y0 + street.y1) / 2;
    g.dashed([7, midA], [43, midA], 0.1, 1.2, 1.2).dashed([7, midS], [43, midS], 0.1, 1.2, 1.2);
    g.dashed([4.5, midS + 2.4], [4.5, midA - 2.4], 0.1, 1.2, 1.2).dashed([45.5, midS + 2.4], [45.5, midA - 2.4], 0.1, 1.2, 1.2);
    for (const x of [14, 27, 39]) {
      g.arrow(x, midA - 1.62, 0).arrow(x + 1, midA + 1.62, Math.PI);
      g.arrow(x - 1, midS - 1.5, 0).arrow(x, midS + 1.5, Math.PI);
    }
    g.arrow(2.6, 14, -Math.PI / 2).arrow(6.5, 14, Math.PI / 2).arrow(43.5, 14, -Math.PI / 2).arrow(47.4, 14, Math.PI / 2);
    this.#mesh(g.build(), this.M.lineSoft, { cast: false, z: 0.005 });
  }

  /** 四面墙：按碰撞多边形的内表面定位，厚度 0.4 m */
  #walls() {
    const { width: W, height: H } = this.lot;
    const t = this.lot.layout.wallThickness;
    const segment = (parent, x0, y0, x1, y1, h = 1) => {
      this.#box(x0, y0, 0, x1, y1, h, this.M.plaster, { parent });
      this.#box(x0, y0, h, x1, y1, h + 0.012, this.M.poche, { parent, cast: false });
    };
    const make = (normal, build) => {
      const scaled = new THREE.Group(); // 单位高度，按需缩放
      const fixtures = new THREE.Group(); // 只在高墙状态显示
      this.group.add(scaled, fixtures);
      build(scaled, fixtures);
      this.walls.push({ normal, scaled, fixtures, h: WALL_HIGH });
    };

    // 北墙：电梯厅、超级图形、桥架、灯带、充电桩
    make([0, 1], (s, f) => {
      segment(s, -t, H, W + t, H + t);
      this.#box(0, H - 0.02, 0, W, H, 0.12, this.M.dark, { parent: f, cast: false });
      this.#box(8, H - 0.05, 2.02, 41.5, H, 2.07, this.M.led, { parent: f, cast: false });
      for (const [z, r] of [[2.26, 0.045], [2.38, 0.03]]) {
        this.#mesh(cylinderX(r, W - 0.6, 14).translate(W / 2, H - 0.09, z), this.M.steel, { parent: f });
      }
      for (let x = 2; x < W; x += 4) this.#box(x, H - 0.16, 2.17, x + 0.05, H, 2.44, this.M.steel, { parent: f });
      const big = textPlane("B1", { height: 1.35, color: "#0071e3", weight: 700, px: 256 });
      big.rotation.x = Math.PI / 2;
      big.position.set(5, H - 0.012, 1.12);
      f.add(big);
      for (const [i, x] of [[1, 12.5], [4, 20], [8, 30], [11, 37.5]].entries()) {
        const n = textPlane(`A${i + 1}`, { height: 0.42, color: "#a9adb2", weight: 600 });
        n.rotation.x = Math.PI / 2;
        n.position.set(x[1], H - 0.012, 1.55);
        f.add(n);
      }
      // 电梯
      this.#box(42.9, H - 0.06, 0, 45.1, H, 2.2, this.M.steel, { parent: f });
      for (const x of [43.02, 44.02]) this.#box(x, H - 0.085, 0.03, x + 0.96, H - 0.05, 2.08, this.M.metal, { parent: f });
      this.#box(45.24, H - 0.03, 1.0, 45.36, H, 1.22, this.M.screen, { parent: f, cast: false });
      this.#box(43.2, H - 0.1, 2.24, 44.8, H, 2.46, this.M.sign, { parent: f, cast: false });
      const label = textPlane("电梯厅  EXIT", { height: 0.12, color: "#ffffff", weight: 700, lit: false });
      label.rotation.x = Math.PI / 2;
      label.position.set(44, H - 0.106, 2.35);
      f.add(label);
      // 消火栓箱
      this.#box(46.6, H - 0.14, 0.6, 47.4, H, 1.7, this.M.white, { parent: f });
      this.#box(46.66, H - 0.15, 0.66, 47.34, H - 0.13, 1.64, std({ color: 0xc8352b, roughness: 0.5 }), { parent: f, cast: false });
    });
    make([0, -1], (s, f) => {
      segment(s, -t, -t, W + t, 0);
      this.#box(9, 0, 2.02, 41, 0.05, 2.07, this.M.led, { parent: f, cast: false });
      this.#mesh(cylinderX(0.045, W - 0.6, 14).translate(W / 2, 0.09, 2.28), this.M.steel, { parent: f });
    });
    // 西墙：入口开洞（道闸封闭，碰撞模型上仍为连续边界）
    make([-1, 0], (s, f) => {
      segment(s, -t, 0, 0, 18.9);
      segment(s, -t, 24.6, 0, H);
      this.#box(-t, 18.9, 2.14, 0, 24.6, 2.5, this.M.plaster, { parent: f });
      this.#box(-t, 18.9, 2.5, 0, 24.6, 2.512, this.M.poche, { parent: f, cast: false });
      this.#box(-t - 0.04, 19.3, 2.2, -t, 24.2, 2.44, this.M.accent, { parent: f, cast: false });
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 14, 14), this.M.steel);
      p.position.set(0.1, 9.4, 2.28);
      p.castShadow = true;
      f.add(p);
    });
    make([1, 0], (s, f) => {
      segment(s, W, 0, W + t, H);
      this.#box(W - 0.05, 4, 2.02, W, 27, 2.07, this.M.led, { parent: f, cast: false });
      const big = textPlane("AUTOPARK", { height: 0.9, color: "#c6c9cd", weight: 700, px: 200, spacing: 0.04 });
      big.rotation.set(Math.PI / 2, -Math.PI / 2, 0);
      big.position.set(W - 0.012, 14, 1.1);
      f.add(big);
    });
  }

  /** 立柱与绿化带 */
  #structure() {
    let index = 0;
    for (const o of this.lot.staticObstacles) {
      const pts = o.polygon.points;
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      if (o.kind === "pillar") {
        const cx = (x0 + x1) / 2;
        const cy = (y0 + y1) / 2;
        const g = new RoundedBoxGeometry(x1 - x0, y1 - y0, WALL_HIGH, 3, 0.035).translate(cx, cy, WALL_HIGH / 2);
        this.#mesh(g, this.M.plaster);
        this.#box(x0 + 0.02, y0 + 0.02, WALL_HIGH, x1 - 0.02, y1 - 0.02, WALL_HIGH + 0.012, this.M.poche, { cast: false });
        // 防撞护角 + 反光带
        const guard = new RoundedBoxGeometry(x1 - x0 + 0.016, y1 - y0 + 0.016, 1.0, 3, 0.04).translate(cx, cy, 0.56);
        this.#mesh(guard, this.M.dark);
        for (const z of [0.3, 0.56, 0.82]) this.#mesh(new RoundedBoxGeometry(x1 - x0 + 0.022, y1 - y0 + 0.022, 0.1, 2, 0.04).translate(cx, cy, z), this.M.line, { cast: false });
        index += 1;
        for (const [rz, dx, dy] of [[0, 0, -1], [Math.PI, 0, 1]]) {
          const n = textPlane(`P${index}`, { height: 0.24, color: "#0071e3", weight: 700 });
          n.rotation.set(Math.PI / 2, rz, 0);
          n.position.set(cx + dx * 0.32, cy + dy * ((y1 - y0) / 2 + 0.004), 1.62);
          this.group.add(n);
        }
        // 柱身灯臂：夜间主通道照明
        const dir = y0 > 20 ? -1 : 1;
        this.#box(cx - 0.03, Math.min(cy, cy + dir * 1.4), 2.34, cx + 0.03, Math.max(cy, cy + dir * 1.4), 2.4, this.M.dark);
        this.#box(cx - 0.022, Math.min(cy + dir * 0.35, cy + dir * 1.36), 2.33, cx + 0.022, Math.max(cy + dir * 0.35, cy + dir * 1.36), 2.34, this.M.led, { cast: false });
      } else if (o.kind === "island") {
        const curb = 0.13;
        const shape = new THREE.Shape([[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((p) => new THREE.Vector2(...p)));
        shape.holes.push(new THREE.Path([[x0 + curb, y0 + curb], [x0 + curb, y1 - curb], [x1 - curb, y1 - curb], [x1 - curb, y0 + curb]].map((p) => new THREE.Vector2(...p))));
        this.#mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.15, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelOffset: -0.015, bevelSegments: 2 }), this.M.concrete);
        this.#box(x0 + curb, y0 + curb, 0, x1 - curb, y1 - curb, 0.11, this.M.soil, { cast: false });
        this.group.add(buildPlanting({ x0, x1, y0, y1 }));
      }
    }
  }

  /** 入口坡道、道闸与岗亭立柱（位于墙外，不参与碰撞） */
  #entrance() {
    const t = this.lot.layout.wallThickness;
    const y0 = 18.9;
    const y1 = 24.6;
    const apron = new THREE.PlaneGeometry(MARGIN + 0.01, y1 - y0).translate(-MARGIN / 2, (y0 + y1) / 2, 0);
    this.#mesh(apron, std({ color: 0x3b3e44, roughness: 0.55 }), { cast: false, z: -0.002 });
    const f = new FlatBuilder();
    f.arrow(-1.75, 20.2, 0, 0.72).arrow(-1.75, 23.3, Math.PI, 0.72);
    f.line([-MARGIN, 21.75], [-0.6, 21.75], 0.1);
    this.#mesh(f.build(), this.M.line, { cast: false, z: 0.003 });
    // 道闸
    const bin = new PartBin();
    for (const y of [y0 + 0.02, y1 - 0.02]) {
      const s = y < 21 ? -1 : 1;
      bin.add("white", new RoundedBoxGeometry(0.32, 0.26, 1.06, 3, 0.03), matrix({ at: [-t - 0.32, y - s * 0.16, 0.53] }));
      bin.add("accent", new THREE.BoxGeometry(0.325, 0.265, 0.09), matrix({ at: [-t - 0.32, y - s * 0.16, 0.88] }));
      const end = 21.75 - s * 0.06;
      const start = y - s * 0.3;
      const n = 6;
      for (let i = 0; i < n; i += 1) {
        const a = start + ((end - start) * i) / n;
        const b = start + ((end - start) * (i + 1)) / n;
        bin.add(i % 2 ? "accent" : "white", new THREE.BoxGeometry(0.045, Math.abs(b - a), 0.085), matrix({ at: [-t - 0.32, (a + b) / 2, 0.94] }));
      }
    }
    bin.add("dark", new RoundedBoxGeometry(0.2, 0.2, 1.5, 3, 0.03), matrix({ at: [-t - 1.0, y0 + 0.16, 0.75] }));
    bin.add("screen", new THREE.BoxGeometry(0.01, 0.14, 0.2), matrix({ at: [-t - 1.105, y0 + 0.16, 1.28] }));
    for (const [k, g] of bin.build()) this.#mesh(g, this.M[k]);
  }

  /** 车轮定位器、充电桩、凸面镜 */
  #furniture() {
    const stops = [];
    for (const s of this.lot.slots) {
      if (s.type !== "perpendicular") continue;
      const k = Math.sin(s.inward);
      const y = s.opening.y + k * (s.depth - 0.6);
      for (const sx of [-0.52, 0.52]) stops.push([s.opening.x + sx, y]);
    }
    const block = softBox([0.62, 0.15, 0.1], { sharp: 1.4, level: 2, shape: (x, y, z) => [x, y * (z > 0 ? 0.72 : 1), z] });
    const inst = new THREE.InstancedMesh(block, this.M.concrete, stops.length);
    stops.forEach(([x, y], i) => inst.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, y, 0.05)));
    inst.castShadow = inst.receiveShadow = true;
    this.group.add(inst);

    const bin = new PartBin();
    const H = this.lot.height;
    for (const i of [2, 5, 7, 10]) {
      const x = this.lot.layout.perpendicular.x0 + this.lot.layout.perpendicular.width * (i + 0.5);
      bin.add("white", new RoundedBoxGeometry(0.34, 0.13, 0.62, 4, 0.05), matrix({ at: [x, H - 0.075, 1.12] }));
      bin.add("dark", new RoundedBoxGeometry(0.26, 0.02, 0.3, 3, 0.01), matrix({ at: [x, H - 0.143, 1.24] }));
      bin.add("screen", new THREE.BoxGeometry(0.2, 0.004, 0.012), matrix({ at: [x, H - 0.155, 1.3] }));
      bin.add("rubber", cylinderZ(0.032, 0.1, 16), matrix({ at: [x, H - 0.17, 0.93], rot: [0.5, 0, 0] }));
      const curve = new THREE.CatmullRomCurve3([[x, H - 0.17, 0.87], [x - 0.12, H - 0.19, 0.42], [x - 0.28, H - 0.15, 0.36], [x - 0.33, H - 0.09, 0.75], [x - 0.2, H - 0.06, 0.9]].map((p) => new THREE.Vector3(...p)));
      bin.add("rubber", new THREE.TubeGeometry(curve, 40, 0.014, 8));
    }
    this.chargers = new THREE.Group();
    for (const [k, g] of bin.build()) this.#mesh(g, this.M[k], { parent: this.chargers });
    this.walls[0].fixtures.add(this.chargers);
  }

  /** 底座刻线：总尺寸、分尺寸、比例尺、图签 */
  #dimensions() {
    const { width: W, height: H } = this.lot;
    const t = this.lot.layout.wallThickness;
    const f = new FlatBuilder();
    const w = 0.03;
    const texts = [];
    const tick = (x, y) => f.line([x - 0.13, y - 0.13], [x + 0.13, y + 0.13], 0.05);
    const chain = (points, axis, offset, size = 0.46) => {
      const at = (s) => (axis === "x" ? [s, offset] : [offset, s]);
      f.line(at(points[0]), at(points[points.length - 1]), w);
      points.forEach((p) => {
        tick(...at(p));
        const o = Math.sign(axis === "x" ? -1 : 1);
        const a = at(p);
        f.line(axis === "x" ? [a[0], a[1] - 0.28 * o * -1] : [a[0] - 0.28, a[1]], axis === "x" ? [a[0], a[1] - 0.16] : [a[0] + 0.16, a[1]], w * 0.8);
      });
      for (let i = 1; i < points.length; i += 1) {
        const len = points[i] - points[i - 1];
        const mid = (points[i] + points[i - 1]) / 2;
        const p = at(mid);
        texts.push([len.toFixed(1), axis === "x" ? p[0] : p[0] + 0.36, axis === "x" ? p[1] + 0.36 : p[1], axis === "x" ? 0 : -Math.PI / 2, size]);
      }
    };
    chain([0, 10, 40, W], "x", -t - 0.95);
    chain([0, W], "x", -t - 1.75, 0.6);
    chain([0, 2.7, 8.7, 11.2, 13.2, 18.5, 25, H], "y", W + t + 0.85);
    chain([0, H], "y", W + t + 1.75, 0.6);
    // 比例尺
    for (let i = 0; i < 5; i += 1) if (i % 2 === 0) f.rect(i, H + t + 1.2, i + 1, H + t + 1.32);
    f.line([0, H + t + 1.2], [5, H + t + 1.2], w).line([0, H + t + 1.32], [5, H + t + 1.32], w);
    texts.push(["0", 0, H + t + 1.62, 0, 0.26], ["5 m", 5, H + t + 1.62, 0, 0.26]);
    this.#mesh(f.build(), this.M.ink, { cast: false, z: -0.005 });
    for (const [text, x, y, rot, size] of texts) {
      const m = textPlane(text, { height: size, color: "#3c3f44", weight: 600 });
      m.position.set(x, y, -0.004);
      m.rotation.z = rot;
      this.group.add(m);
    }
    const title = textPlane("AutoPark  B1", { height: 0.62, color: "#1d1d1f", weight: 700, align: "left", px: 160 });
    title.position.set(0, -t - 1.72 + 0.0, -0.004);
    title.position.y = H + t + 1.36;
    title.position.x = 8;
    this.group.add(title);
    const sub = textPlane("32 车位 · 垂直 2.5 × 5.3 · 侧方 6.2 / 7.0 × 2.5 · 单位 m", { height: 0.3, color: "#6e6e73", weight: 500, align: "left" });
    sub.position.set(14.2, H + t + 1.32, -0.004);
    this.group.add(sub);
  }

  /** 车位编号与占用指示灯：占用状态变化时只改颜色 */
  #slotMarks() {
    this.slotMarks = new Map();
    const led = new RoundedBoxGeometry(0.5, 0.055, 0.03, 2, 0.012);
    for (const s of this.lot.slots) {
      const k = Math.sin(s.inward);
      const num = textPlane(s.id, { height: 0.4, color: "#ffffff", weight: 700, spacing: 0.02 });
      num.position.set(s.opening.x, s.opening.y - k * 0.52, 0.0085);
      this.group.add(num);
      const mat = std({ color: 0x10161c, emissive: COLORS.ok, emissiveIntensity: 1.6 });
      const lamp = this.#mesh(led, mat, { cast: false });
      lamp.position.set(s.opening.x, s.opening.y - k * 0.14, 0.012);
      this.slotMarks.set(s.id, { num, lamp });
    }
  }

  #nightLights() {
    this.lamps = [];
    const add = (x, y, tx, ty, power, angle = 0.95) => {
      const l = new THREE.SpotLight(0xffe9cf, 0, 26, angle, 1, 1.2);
      l.position.set(x, y, 8.5);
      l.target.position.set(tx, ty, 0);
      this.group.add(l, l.target);
      this.lamps.push({ l, power });
    };
    add(15, 21.5, 15, 21.5, 62);
    add(34, 21.5, 34, 21.5, 62);
    add(16, 6, 16, 6, 46);
    add(35, 6, 35, 6, 46);
    add(46, 14, 46, 14, 26, 0.8);
  }

  /** 场景内容变化：占用、锥桶、接触阴影 */
  sync(obstacles) {
    for (const s of this.lot.slots) {
      const { num, lamp } = this.slotMarks.get(s.id);
      num.material.color.set(s.occupied ? 0x7b8087 : 0xffffff);
      lamp.material.emissive.set(s.occupied ? COLORS.danger : COLORS.ok);
      lamp.material.emissiveIntensity = s.occupied ? 0.35 : 1.8;
    }
    this.cones.clear();
    if (!this.coneGeo) this.coneGeo = buildCone();
    for (const c of this.lot.cones) {
      const g = new THREE.Group();
      for (const [k, geo] of this.coneGeo) this.#mesh(geo, this.M[k], { parent: g });
      g.position.set(c.x, c.y, 0);
      g.rotation.z = (c.x * 7.3 + c.y * 3.1) % 1.5;
      this.cones.add(g);
    }
    this.contact.update(obstacles);
  }

  /** 按镜头方位升降墙体；返回是否仍在变化（用于刷新阴影） */
  updateWalls(cameraDir, topView, dt) {
    let moving = false;
    for (const w of this.walls) {
      const facing = w.normal[0] * cameraDir.x + w.normal[1] * cameraDir.y;
      const goal = topView || facing > 0.18 ? WALL_LOW : WALL_HIGH;
      if (Math.abs(goal - w.h) > 0.004) {
        w.h += (goal - w.h) * Math.min(1, dt * 7);
        moving = true;
      } else w.h = goal;
      w.scaled.scale.z = w.h;
      w.fixtures.visible = w.h > WALL_HIGH * 0.94;
    }
    return moving;
  }

  setNight(t) {
    this.night = t;
    this.M.led.emissiveIntensity = 0.6 + 2.6 * t;
    this.M.sign.emissiveIntensity = 0.7 + 1.8 * t;
    this.M.screen.emissiveIntensity = 1 + 1.6 * t;
    this.baseShadow.material.opacity = 0.34 + 0.3 * t;
    for (const { l, power } of this.lamps) l.intensity = power * t;
  }
}

function buildCone() {
  const bin = new PartBin();
  bin.add("rubber", new RoundedBoxGeometry(0.42, 0.42, 0.045, 3, 0.018), matrix({ at: [0, 0, 0.023] }));
  const radius = (z) => 0.148 - (z / 0.68) * 0.118;
  const ring = (z0, z1, key) => bin.add(key, cylinderZ(radius(z0), z1 - z0, 32, radius(z1)), matrix({ at: [0, 0, 0.04 + (z0 + z1) / 2] }));
  ring(0, 0.2, "cone");
  ring(0.2, 0.33, "white");
  ring(0.33, 0.43, "cone");
  ring(0.43, 0.53, "white");
  ring(0.53, 0.68, "cone");
  return bin.build();
}

