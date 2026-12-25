/**
 * 算法可视化图层（贴地发光图形）。
 *
 * 搜索树保存了每个节点的航向角，因此可以“升维”：把 θ 作为高度轴展开，
 * 直接看到 Hybrid A* 在 (x, y, θ) 位姿空间里的生长过程。
 */

import * as THREE from "three";
import { vehicleFootprint } from "../model/vehicle.js";
import { COLORS } from "./materials.js";

const C = (hex) => new THREE.Color(hex);
const THETA_HEIGHT = 7.5; // θ ∈ [−π, π) 映射到的高度范围 (m)
export const thetaToZ = (theta) => {
  const t = (((theta + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return 0.4 + (t / (2 * Math.PI)) * THETA_HEIGHT;
};

// ———————————————— 线带 ————————————————

/** 折线 → 等宽平面带。uv.x 为累计长度 (m)，uv.y ∈ [−1, 1] */
function ribbonData(points, width, closed = false) {
  const n = points.length;
  const pos = [];
  const uv = [];
  const off = [];
  let s = 0;
  const rails = points.map((p, i) => {
    const a = points[closed ? (i + n - 1) % n : Math.max(0, i - 1)];
    const b = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    dx /= l;
    dy /= l;
    // 斜接补偿，避免转角变细
    let m = 1;
    if (a !== p && b !== p) {
      const l1 = Math.hypot(p.x - a.x, p.y - a.y) || 1;
      const c = ((p.x - a.x) / l1) * dx + ((p.y - a.y) / l1) * dy;
      m = Math.min(1.6, 1 / Math.max(0.3, c));
    }
    const h = (width / 2) * m;
    if (i > 0) s += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y);
    return [p.x, p.y, -dy * h, dx * h, s];
  });
  const count = closed ? n : n - 1;
  const put = (r, side, along) => {
    pos.push(r[0], r[1], 0);
    off.push(r[2] * side, r[3] * side);
    uv.push(along, side);
  };
  for (let i = 0; i < count; i += 1) {
    const a = rails[i];
    const b = rails[(i + 1) % n];
    const sb = i + 1 < n ? b[4] : a[4] + Math.hypot(b[0] - a[0], b[1] - a[1]);
    put(a, 1, a[4]);
    put(a, -1, a[4]);
    put(b, -1, sb);
    put(a, 1, a[4]);
    put(b, -1, sb);
    put(b, 1, sb);
  }
  return { pos, uv, off };
}

const RIBBON_VERT = /* glsl */ `
  attribute vec3 tint; attribute float speed; attribute vec2 aOffset;
  uniform float uViewHeight, uMinPx;
  varying vec2 vUv; varying vec3 vTint; varying float vSpeed;
  void main() {
    vUv = uv; vTint = tint; vSpeed = speed;
    // 世界宽度换算到屏幕不足 uMinPx 时加宽，远景里细线也不会消失
    float depth = -(modelViewMatrix * vec4(position, 1.0)).z;
    float px = 2.0 * depth / (projectionMatrix[1][1] * uViewHeight);
    float k = max(1.0, 0.5 * uMinPx * px / max(length(aOffset), 1e-4));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy + aOffset * k, position.z, 1.0);
  }`;
/** 所有线带共享的视口高度 */
const VIEW_HEIGHT = { value: 900 };

const RIBBON_FRAG = /* glsl */ `
  uniform float uDash, uGap, uAlpha, uTime, uMode, uSpeedColor, uHalf, uReveal;
  varying vec2 vUv; varying vec3 vTint; varying float vSpeed;
  vec3 ramp(float t) {
    vec3 a = vec3(0.10, 0.16, 0.42), b = vec3(0.12, 0.55, 1.0), c = vec3(0.92, 0.98, 1.0);
    return t < 0.55 ? mix(a, b, t / 0.55) : mix(b, c, (t - 0.55) / 0.45);
  }
  void main() {
    float across = abs(vUv.y);
    vec3 color = vTint;
    float alpha = uAlpha;
    if (uMode > 0.5) {
      // 轨迹带：中心实线 + 两侧淡色 + 沿行驶方向流动的箭头
      float d = across * uHalf;
      float core = 1.0 - smoothstep(0.034, 0.034 + fwidth(d) * 1.5, d);
      float phase = fract((vUv.x - uTime * 0.9 + d * 1.15) / 1.1);
      float chev = smoothstep(0.0, 0.04, phase) * (1.0 - smoothstep(0.13, 0.17, phase));
      if (uSpeedColor > 0.5) { color = ramp(vSpeed); alpha = 0.95; color += chev * 0.18; }
      else { alpha = max(core, max(0.24, chev * 0.8)); color = mix(color, vec3(1.0), core * 0.25 + chev * 0.3); }
      alpha *= step(vUv.x, uReveal);
    } else if (uDash > 0.0) {
      float m = mod(vUv.x, uDash + uGap);
      float w = fwidth(vUv.x);
      alpha *= smoothstep(0.0, w, m) * (1.0 - smoothstep(uDash - w, uDash, m));
    }
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(color, alpha);
  }`;

function ribbonMaterial({ dash = 0, gap = 0, alpha = 1, mode = 0, half = 0.1 } = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: RIBBON_VERT,
    fragmentShader: RIBBON_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uDash: { value: dash }, uGap: { value: gap }, uAlpha: { value: alpha }, uTime: { value: 0 },
      uMode: { value: mode }, uSpeedColor: { value: 0 }, uHalf: { value: half }, uReveal: { value: 1e6 }, uViewHeight: VIEW_HEIGHT, uMinPx: { value: mode ? 5 : 1.7 },
    },
  });
}

/** 一组同材质的线带，可整体重建 */
class RibbonLayer {
  constructor(z, options, order = 6) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), ribbonMaterial(options));
    this.mesh.position.z = z;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
  }

  /** lines: [{ points, width, color, closed?, speed?: number[] }] */
  set(lines) {
    const pos = [];
    const uv = [];
    const off = [];
    const tint = [];
    const speed = [];
    for (const line of lines) {
      if (line.points.length < 2) continue;
      const d = ribbonData(line.points, line.width, line.closed);
      for (const v of d.pos) pos.push(v);
      for (const v of d.uv) uv.push(v);
      for (const v of d.off) off.push(v);
      const c = line.color;
      const quads = d.pos.length / 18;
      for (let i = 0; i < quads; i += 1) {
        for (let k = 0; k < 6; k += 1) tint.push(c.r, c.g, c.b);
        const a = line.speed ? line.speed[i] : 0;
        const b = line.speed ? line.speed[Math.min(line.speed.length - 1, i + 1)] : 0;
        speed.push(a, a, b, a, b, b);
      }
    }
    this.mesh.geometry.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute("aOffset", new THREE.Float32BufferAttribute(off, 2));
    g.setAttribute("tint", new THREE.Float32BufferAttribute(tint, 3));
    g.setAttribute("speed", new THREE.Float32BufferAttribute(speed, 1));
    this.mesh.geometry = g;
    this.mesh.visible = pos.length > 0;
  }

  get u() {
    return this.mesh.material.uniforms;
  }
}

const circlePoints = (x, y, r, n = 40) =>
  Array.from({ length: n }, (_, i) => ({ x: x + r * Math.cos((i / n) * Math.PI * 2), y: y + r * Math.sin((i / n) * Math.PI * 2) }));

const seg = (a, b) => [{ x: a.x, y: a.y }, { x: b.x, y: b.y }];

// ———————————————— 标量场（代价地图 / 启发函数） ————————————————

function fieldMesh(grid, values, { mode, max }) {
  const { cols, rows, resolution } = grid;
  const data = new Uint16Array(cols * rows * 4);
  const H = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < cols * rows; i += 1) {
    const v = values[i];
    const ok = Number.isFinite(v);
    data[i * 4] = H(ok ? Math.min(v, 6e4) : 0);
    data[i * 4 + 1] = H(ok ? 1 : 0);
    data[i * 4 + 3] = H(1);
  }
  const map = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat, THREE.HalfFloatType);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uMap: { value: map }, uMax: { value: max }, uMode: { value: mode }, uTime: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform float uMax, uMode, uTime; varying vec2 vUv;
      float iso(float v, float step_, float w) {
        float f = abs(fract(v / step_ - 0.5) - 0.5) * step_;
        float d = fwidth(v);
        return 1.0 - smoothstep(d * w, d * (w + 1.0), f);
      }
      void main() {
        vec4 s = texture2D(uMap, vUv);
        vec3 color; float alpha;
        if (uMode < 0.5) {
          float risk = exp(-s.r / 0.85);
          color = mix(vec3(1.0, 0.62, 0.12), vec3(1.0, 0.12, 0.06), smoothstep(0.25, 0.95, risk));
          alpha = 0.62 * smoothstep(0.04, 1.0, risk) + 0.3 * iso(s.r, 0.5, 0.6) * step(0.05, s.r) * smoothstep(3.6, 0.4, s.r);
        } else {
          float v = s.r / max(s.g, 1e-3);
          float t = 1.0 - clamp(v / uMax, 0.0, 1.0);
          color = mix(vec3(0.05, 0.12, 0.42), vec3(0.25, 0.72, 1.0), t * t);
          float line = iso(v, 5.0, 0.9), thin = iso(v, 1.0, 0.3);
          float wave = smoothstep(0.93, 1.0, 1.0 - abs(fract(v / 14.0 + uTime * 0.22) - 0.5) * 2.0);
          color = mix(color, vec3(0.9, 0.97, 1.0), line * 0.75);
          alpha = (0.18 + 0.5 * t * t + line * 0.5 + thin * 0.1 + wave * 0.18) * smoothstep(0.55, 0.95, s.g);
        }
        gl_FragColor = vec4(color, min(alpha, 0.9));
      }`,
  });
  const w = cols * resolution;
  const h = rows * resolution;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h).translate(w / 2, h / 2, 0), material);
  mesh.position.z = 0.011;
  mesh.renderOrder = 3;
  mesh.userData.map = map;
  return mesh;
}

// ———————————————— 主类 ————————————————

export class Overlays {
  constructor(ghostGeometry) {
    this.group = new THREE.Group();
    this.key = {};
    this.lift = 0;
    const add = (o) => {
      this.group.add(o.mesh || o);
      return o;
    };
    this.path = add(new RibbonLayer(0.024, { mode: 1, half: 0.17 }, 8));
    this.raw = add(new RibbonLayer(0.028, { dash: 0.22, gap: 0.16, alpha: 0.85 }, 9));
    this.sweep = add(new RibbonLayer(0.018, { alpha: 0.42 }, 5));
    this.rsMiss = add(new RibbonLayer(0.03, { dash: 0.26, gap: 0.18, alpha: 0.85 }, 9));
    this.rsHit = add(new RibbonLayer(0.032, { alpha: 0.95 }, 10));
    this.goalLines = add(new RibbonLayer(0.021, { alpha: 0.95 }, 6));
    this.slotLines = add(new RibbonLayer(0.02, { alpha: 0.95 }, 6));
    this.icr = add(new RibbonLayer(0.034, { dash: 0.3, gap: 0.2, alpha: 0.9 }, 10));
    this.trackLines = add(new RibbonLayer(0.036, { alpha: 0.95 }, 11));
    this.egoLines = add(new RibbonLayer(0.03, { dash: 0.24, gap: 0.14, alpha: 0.95 }, 11));

    this.slotFill = add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0.2 })));
    this.slotFill.position.z = 0.013;
    this.slotFill.renderOrder = 4;
    this.slotFill.visible = false;

    this.fields = new Map();
    this.tree = null;
    this.path3d = add(new THREE.Group());
    this.axis = add(this.#thetaAxis());
    this.fans = add(this.#sensorFans());
    this.trail = add(this.#trail());
    this.ghost = add(this.#ghost(ghostGeometry));
    this.guides = this.#guides();
    // 倒车影像里只保留辅助线与轨迹，雷达扇面和全息车影会挡住视线
    this.fans.layers.set(1);
    this.ghost.layers.set(1);
  }

  // —— 目标位姿的全息车影 ——
  #ghost(geometry) {
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: C(COLORS.forward) }, uAlpha: { value: 1 }, uTime: { value: 0 } },
      vertexShader: `varying vec3 vN; varying vec3 vV; varying float vZ;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vZ = position.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uColor; uniform float uAlpha, uTime; varying vec3 vN; varying vec3 vV; varying float vZ;
        void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
          float scan = smoothstep(0.05, 0.0, abs(vZ - mod(uTime * 0.55, 2.2)));
          gl_FragColor = vec4(mix(uColor, vec3(1.0), f * 0.35), (0.07 + f * 0.75 + scan * 0.35) * uAlpha); }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 12;
    mesh.visible = false;
    return mesh;
  }

  // —— 雷达扇面：12 个实例共享一个单位扇形 ——
  #sensorFans() {
    const n = 24;
    const rings = 5;
    const pos = [];
    for (let j = 0; j < rings; j += 1) {
      for (let i = 0; i < n; i += 1) {
        const a0 = i / n - 0.5;
        const a1 = (i + 1) / n - 0.5;
        const r0 = j / rings;
        const r1 = (j + 1) / rings;
        pos.push(a0, r0, 0, a0, r1, 0, a1, r1, 0, a0, r0, 0, a1, r1, 0, a1, r0, 0);
      }
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    const inst = (name, size) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(12 * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
    };
    inst("iPose", 4); // x, y, yaw, fov
    inst("iRange", 2); // 当前距离, 是否有回波
    inst("iColor", 3);
    g.instanceCount = 12;
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: `attribute vec4 iPose; attribute vec2 iRange; attribute vec3 iColor; varying vec2 vP; varying float vHit; varying vec3 vC; varying float vR;
        void main(){ float a = iPose.z + position.x * iPose.w; float r = position.y * iRange.x; vP = position.xy; vHit = iRange.y; vC = iColor; vR = r;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(iPose.x + cos(a) * r, iPose.y + sin(a) * r, 0.0, 1.0); }`,
      fragmentShader: `uniform float uTime; varying vec2 vP; varying float vHit; varying vec3 vC; varying float vR;
        void main(){ float side = smoothstep(0.5, 0.36, abs(vP.x)); float wave = smoothstep(0.72, 1.0, 1.0 - abs(fract(vR * 1.6 - uTime * 1.1) - 0.5) * 2.0);
          float fade = vHit > 0.5 ? 1.0 : 1.0 - vP.y; float w = fwidth(vR);
          float rim = vHit * smoothstep(0.075 + w, 0.075, (1.0 - vP.y) * vR / max(vP.y, 0.01));
          float a = side * fade * (0.1 + 0.2 * wave) * (vHit > 0.5 ? 1.25 : 0.75) + rim * 0.95 * smoothstep(0.5, 0.47, abs(vP.x));
          gl_FragColor = vec4(mix(vC, vec3(1.0), rim * 0.2), a); }`,
    });
    const mesh = new THREE.Mesh(g, material);
    mesh.position.z = 0.04;
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    return mesh;
  }

  // —— 四轮轨迹：阿克曼几何下四条轮迹互不重合 ——
  #trail() {
    const max = 5200;
    const g = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(new Float32Array(max * 5 * 18), 3);
    position.setUsage(THREE.DynamicDrawUsage);
    const color = new THREE.BufferAttribute(new Float32Array(max * 5 * 24), 4);
    color.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("position", position);
    g.setAttribute("color", color);
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    mesh.position.z = 0.026;
    mesh.frustumCulled = false;
    mesh.renderOrder = 8;
    mesh.visible = false;
    this.trailState = { log: null, built: 0, max };
    return mesh;
  }

  #thetaAxis() {
    const g = new THREE.Group();
    const m = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, THETA_HEIGHT, 8).rotateX(Math.PI / 2).translate(0, 0, 0.4 + THETA_HEIGHT / 2), m);
    g.add(pole);
    for (let i = 0; i <= 4; i += 1) {
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.03, 0.03), m);
      t.position.set(0.25, 0, 0.4 + (THETA_HEIGHT * i) / 4);
      g.add(t);
    }
    g.position.set(1.0, 28.6, 0);
    g.visible = false;
    return g;
  }

  /** 倒车影像动态辅助线（仅后视相机可见，layer 2） */
  #guides() {
    const g = new RibbonLayer(0.05, { alpha: 0.95 }, 20);
    g.mesh.layers.set(2);
    g.mesh.visible = true;
    this.group.add(g.mesh);
    return g;
  }

  // ———————————————— 规划数据变化时重建 ————————————————

  setPlan(plan, vehicle) {
    for (const mesh of this.fields.values()) {
      this.group.remove(mesh);
      mesh.userData.map.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.fields.clear();
    if (this.tree) {
      this.group.remove(this.tree);
      this.tree.geometry.dispose();
      this.tree.material.dispose();
      this.tree = null;
    }
    this.path3d.traverse((o) => o.geometry?.dispose());
    this.path3d.clear();
    for (const l of [this.path, this.raw, this.sweep, this.rsMiss, this.rsHit, this.goalLines]) l.set([]);
    this.ghost.visible = false;
    this.rsKey = null;
    this.plan = plan;
    if (!plan) return;

    if (plan.search?.tree?.length) this.#buildTree(plan);
    const fwd = C(COLORS.forward);
    const rev = C(COLORS.reverse);
    // 目标轮廓：四角标线 + 预目标
    const box = vehicleFootprint(vehicle, plan.goal, 0.06).points;
    const lines = [];
    for (let i = 0; i < 4; i += 1) {
      const p = box[i];
      for (const q of [box[(i + 1) % 4], box[(i + 3) % 4]]) {
        const l = Math.hypot(q.x - p.x, q.y - p.y);
        const k = Math.min(0.5, 0.55 / l);
        lines.push({ points: seg(p, { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k }), width: 0.07, color: C(0xffffff) });
      }
    }
    if (plan.preGoal && (plan.preGoal.x !== plan.goal.x || plan.preGoal.y !== plan.goal.y)) {
      lines.push({ points: vehicleFootprint(vehicle, plan.preGoal, 0).points, closed: true, width: 0.025, color: C(0x8fc4ff) });
    }
    this.goalLines.set(lines);
    if (!plan.success) return;

    const pts = plan.trajectory.points;
    const vmax = Math.max(0.1, ...pts.map((p) => p.v));
    this.path.set(plan.segments.map((s) => ({ points: s.points, width: 0.34, color: s.dir > 0 ? fwd : rev, speed: s.points.map((p) => (p.v ?? 0) / vmax) })));
    this.raw.set([{ points: plan.search.path, width: 0.05, color: C(0xffffff) }]);
    const sweep = [];
    let last = -Infinity;
    for (const p of pts) {
      if (p.sGlobal - last < 0.6) continue;
      last = p.sGlobal;
      sweep.push({ points: vehicleFootprint(vehicle, p, 0).points, closed: true, width: 0.022, color: p.dir > 0 ? fwd : rev });
    }
    this.sweep.set(sweep);
    // 位姿空间中的解：沿 θ 高度展开的管线，θ 跨越 ±π 处断开
    let run = [];
    const flush = (dir) => {
      if (run.length > 3) {
        const curve = new THREE.CatmullRomCurve3(run);
        this.path3d.add(new THREE.Mesh(new THREE.TubeGeometry(curve, run.length, 0.055, 8), new THREE.MeshBasicMaterial({ color: dir > 0 ? COLORS.forward : COLORS.reverse })));
      }
      run = [];
    };
    let prev = null;
    for (const p of plan.search.path) {
      const v = new THREE.Vector3(p.x, p.y, thetaToZ(p.theta));
      if (prev && (Math.abs(v.z - prev.v.z) > THETA_HEIGHT / 2 || p.dir !== prev.dir)) {
        const keep = p.dir !== prev.dir && Math.abs(v.z - prev.v.z) < THETA_HEIGHT / 2 ? prev.v : null;
        flush(prev.dir);
        if (keep) run.push(keep.clone());
      }
      run.push(v);
      prev = { v, dir: p.dir };
    }
    if (prev) flush(prev.dir);
  }

  #buildTree(plan) {
    const tree = plan.search.tree;
    const pos = [];
    const order = [];
    const dirs = [];
    tree.forEach((edge, i) => {
      const p = edge.pts;
      const n = p.length / 2;
      for (let k = 0; k < n - 1; k += 1) {
        // 切线方向即航向；倒车时反向
        const heading = Math.atan2(p[2 * k + 3] - p[2 * k + 1], p[2 * k + 2] - p[2 * k]) + (edge.dir > 0 ? 0 : Math.PI);
        const z = thetaToZ(heading);
        pos.push(p[2 * k], p[2 * k + 1], z, p[2 * k + 2], p[2 * k + 3], z);
        order.push(i, i);
        dirs.push(edge.dir, edge.dir);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aOrder", new THREE.Float32BufferAttribute(order, 1));
    g.setAttribute("aDir", new THREE.Float32BufferAttribute(dirs, 1));
    const alpha = THREE.MathUtils.clamp(0.75 - tree.length / 16000, 0.22, 0.7);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uFront: { value: 0 }, uTotal: { value: tree.length }, uLift: { value: 0 }, uAlpha: { value: alpha } },
      vertexShader: `attribute float aOrder, aDir; uniform float uFront, uTotal, uLift; varying float vAge, vDir;
        void main(){ vAge = uFront - aOrder; vDir = aDir; vec3 p = vec3(position.xy, mix(0.022, position.z, uLift)); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform float uAlpha, uTotal, uFront; varying float vAge, vDir;
        void main(){ if (vAge < 0.0) discard; vec3 c = vDir > 0.0 ? vec3(0.22, 0.58, 1.0) : vec3(1.0, 0.56, 0.18);
          float fresh = uFront < uTotal ? exp(-vAge / max(24.0, uTotal * 0.02)) : 0.0;
          gl_FragColor = vec4(mix(c, vec3(1.0), fresh * 0.85), mix(uAlpha, 1.0, fresh)); }`,
    });
    this.tree = new THREE.LineSegments(g, material);
    this.tree.userData.alpha = alpha;
    this.tree.frustumCulled = false;
    this.tree.renderOrder = 6;
    this.group.add(this.tree);
  }

  #field(kind) {
    if (this.fields.has(kind) || !this.plan) return this.fields.get(kind);
    let mesh = null;
    if (kind === "costmap" && this.plan.gridMap) mesh = fieldMesh(this.plan.gridMap, this.plan.gridMap.dist, { mode: 0, max: 1 });
    if (kind === "heuristic" && this.plan.heuristic2d) {
      const h = this.plan.heuristic2d;
      let max = 1;
      for (const v of h.cost) if (Number.isFinite(v) && v > max) max = v;
      mesh = fieldMesh(h, h.cost, { mode: 1, max });
    }
    if (mesh) {
      this.fields.set(kind, mesh);
      this.group.add(mesh);
    }
    return mesh;
  }

  // ———————————————— 逐帧 ————————————————

  update(frame, time, dt, labels, viewHeight) {
    VIEW_HEIGHT.value = viewHeight;
    const { layers: L, plan, vehicle, ego } = frame;
    if (this.plan !== plan) this.setPlan(plan, vehicle);
    const planar = !L.cspace;
    this.lift += ((planar ? 0 : 1) - this.lift) * Math.min(1, dt * 3.5);
    if (planar && this.lift < 0.002) this.lift = 0;

    for (const kind of ["costmap", "heuristic"]) {
      const mesh = L[kind] ? this.#field(kind) : this.fields.get(kind);
      if (mesh) {
        mesh.visible = L[kind];
        mesh.material.uniforms.uTime.value = time;
      }
    }

    this.#slots(frame, time);

    const done = frame.searchProgress >= 1;
    if (this.tree) {
      this.tree.visible = L.tree;
      const total = plan.search.tree.length;
      this.tree.material.uniforms.uFront.value = done ? total : total * frame.searchProgress;
      this.tree.material.uniforms.uLift.value = this.lift;
      // 搜索结束后压暗，让最终轨迹浮出来
      const a = this.tree.material.uniforms.uAlpha;
      const goal = this.tree.userData.alpha * (done && L.path && this.lift < 0.5 ? 0.4 : 1);
      a.value += (goal - a.value) * Math.min(1, dt * 3);
    }
    this.axis.visible = this.lift > 0.02 && !!plan;
    this.axis.scale.z = Math.max(0.01, this.lift);
    if (this.axis.visible && this.lift > 0.5) {
      ["−180°", "−90°", "0°", "90°", "180°"].forEach((t, i) => labels.set(`th${i}`, t, 0.8, 28.6, 0.4 + (THETA_HEIGHT * i) / 4, "axis"));
      labels.set("thx", "航向 θ", 1.0, 28.6, THETA_HEIGHT + 1.1, "axis strong");
    }
    this.path3d.visible = done && this.lift > 0.02;
    this.path3d.scale.z = Math.max(0.01, this.lift);

    this.#rsTrials(plan, L.rs, frame.searchProgress);
    const ok = !!plan?.success && done;
    if (ok && !this.wasDone) this.revealFrom = time;
    this.wasDone = ok;
    this.path.mesh.visible = ok && L.path;
    this.path.u.uTime.value = time;
    this.path.u.uSpeedColor.value = L.speedColor ? 1 : 0;
    this.path.u.uReveal.value = (time - (this.revealFrom || 0)) * 26;
    this.raw.mesh.visible = ok && L.raw;
    this.sweep.mesh.visible = ok && L.sweep;
    this.goalLines.mesh.visible = !!plan;
    if (ok && (L.path || L.raw)) this.#pathLabels(plan, L, labels);

    // 全息车影：本车驶近时淡出
    this.ghost.visible = !!plan;
    if (plan) {
      const g = plan.goal;
      this.ghost.position.set(g.x, g.y, 0.004);
      this.ghost.rotation.z = g.theta;
      const near = Math.hypot(ego.x - g.x, ego.y - g.y);
      this.ghost.material.uniforms.uAlpha.value = THREE.MathUtils.smoothstep(near, 0.6, 4.5) * 0.8;
      this.ghost.material.uniforms.uTime.value = time;
      this.ghost.material.uniforms.uColor.value.set(plan.success ? COLORS.forward : COLORS.danger);
    }

    this.fans.visible = !!frame.readings;
    if (frame.readings) this.#sensors(frame.readings, time);
    this.#trailUpdate(frame, vehicle);
    this.#tracking(frame, L.tracking, labels);
    this.#egoOutline(frame);
    this.#rearGuides(ego, vehicle);
  }

  #slots(frame, time) {
    const pick = (id) => frame.lot.slots.find((s) => s.id === id);
    const sel = pick(frame.selectedSlotId);
    const hov = frame.hoverSlotId !== frame.selectedSlotId ? pick(frame.hoverSlotId) : null;
    const key = `${sel?.id}|${hov?.id}|${hov?.occupied}`;
    if (key !== this.key.slots) {
      this.key.slots = key;
      const lines = [];
      if (sel) lines.push({ points: sel.polygon.points, closed: true, width: 0.11, color: C(COLORS.forward) });
      if (hov) lines.push({ points: hov.polygon.points, closed: true, width: 0.07, color: hov.occupied ? C(COLORS.danger) : C(0xffffff) });
      this.slotLines.set(lines);
    }
    const target = sel || hov;
    this.slotFill.visible = !!target;
    if (target) {
      this.slotFill.scale.set(target.width, target.depth, 1);
      this.slotFill.position.x = target.center.x;
      this.slotFill.position.y = target.center.y;
      this.slotFill.material.color.set(sel ? COLORS.forward : target.occupied ? COLORS.danger : 0xffffff);
      this.slotFill.material.opacity = sel ? 0.24 + 0.1 * Math.sin(time * 2.6) : 0.12;
    }
  }

  #rsTrials(plan, on, progress) {
    const trials = plan?.search?.rsTrials || [];
    const show = on && trials.length > 0;
    this.rsHit.mesh.visible = show && !!this.rsHit.count;
    this.rsMiss.mesh.visible = show && !!this.rsMiss.count;
    if (!show) return;
    const done = progress >= 1;
    const current = done ? Infinity : (plan.search.tree?.length || 1) * progress;
    let n = 0;
    while (n < trials.length && trials[n].iteration <= current + 1) n += 1;
    const key = `${n}|${done}`;
    if (key === this.rsKey) return;
    this.rsKey = key;
    const recent = trials.slice(Math.max(0, n - (done ? 4 : 8)), n);
    const miss = [];
    const hit = [];
    for (const t of recent) {
      const points = [];
      for (let k = 0; k < t.points.length; k += 2) points.push({ x: t.points[k], y: t.points[k + 1] });
      if (t.success) hit.push({ points, width: done ? 0.045 : 0.09, color: C(COLORS.ok) });
      else {
        miss.push({ points, width: 0.05, color: C(0xff5a50) });
        const e = points[points.length - 1];
        for (const s of [1, -1]) hit.push({ points: seg({ x: e.x - 0.2, y: e.y - 0.2 * s }, { x: e.x + 0.2, y: e.y + 0.2 * s }), width: 0.07, color: C(COLORS.danger) });
      }
    }
    this.rsMiss.set(miss);
    this.rsHit.set(hit);
    this.rsMiss.count = miss.length;
    this.rsHit.count = hit.length;
  }

  #pathLabels(plan, L, labels) {
    if (L.path) {
      plan.segments.slice(0, -1).forEach((s, i) => {
        const p = s.points[s.points.length - 1];
        labels.set(`sh${i}`, String(i + 1), p.x, p.y, 0.05, "shift");
      });
    }
    if (L.raw) {
      const i = plan.search.path.findIndex((p) => p.source === "rs");
      if (i > 0) {
        const p = plan.search.path[i - 1];
        labels.set("rs", `RS ${plan.search.analytic?.word || ""}`, p.x, p.y, 0.4, "tag");
      }
    }
  }

  #sensors(readings, time) {
    const g = this.fans.geometry;
    const pose = g.attributes.iPose;
    const range = g.attributes.iRange;
    const color = g.attributes.iColor;
    const c = new THREE.Color();
    readings.forEach((r, i) => {
      pose.setXYZW(i, r.origin.x, r.origin.y, r.yawWorld, r.fov);
      range.setXY(i, r.distance ?? r.maxRange, r.distance === null ? 0 : 1);
      const d = r.distance;
      c.set(d === null ? 0x5fb2ff : d < 0.3 ? COLORS.danger : d < 0.6 ? 0xff7a1a : d < 1.2 ? COLORS.warning : COLORS.ok);
      color.setXYZ(i, c.r, c.g, c.b);
    });
    pose.needsUpdate = range.needsUpdate = color.needsUpdate = true;
    this.fans.material.uniforms.uTime.value = time;
  }

  #trailUpdate(frame, vehicle) {
    const T = this.trailState;
    const log = frame.log;
    this.trail.visible = !!log && log.x.length > 2;
    if (T.log !== log) {
      T.log = log;
      T.built = 0;
    }
    if (!log) return;
    const step = 3;
    const pos = this.trail.geometry.attributes.position;
    const col = this.trail.geometry.attributes.color;
    const total = Math.min(T.max, Math.floor((log.x.length - 1) / step));
    const h = vehicle.track / 2;
    const tracks = [[0, h, 0.09, 0.32], [0, -h, 0.09, 0.32], [vehicle.wheelbase, h, 0.05, 0.22], [vehicle.wheelbase, -h, 0.05, 0.22], [0, 0, 0.045, 0.95]];
    const at = (i, tr, side) => {
      const c = Math.cos(log.theta[i]);
      const s = Math.sin(log.theta[i]);
      const ly = tr[1] + (side * tr[2]) / 2;
      return [log.x[i] + tr[0] * c - ly * s, log.y[i] + tr[0] * s + ly * c];
    };
    for (let k = T.built; k < total; k += 1) {
      const i0 = k * step;
      const i1 = i0 + step;
      tracks.forEach((tr, t) => {
        const a = at(i0, tr, 1);
        const b = at(i0, tr, -1);
        const c = at(i1, tr, -1);
        const d = at(i1, tr, 1);
        const v = (k * 5 + t) * 6;
        [a, b, c, a, c, d].forEach((p, n) => {
          pos.setXYZ(v + n, p[0], p[1], 0);
          col.setXYZW(v + n, 1, 1, 1, tr[3]);
        });
      });
    }
    if (total > T.built) {
      for (const [attr, size] of [[pos, 18], [col, 24]]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(T.built * 5 * size, (total - T.built) * 5 * size);
        attr.needsUpdate = true;
      }
      T.built = total;
    }
    const end = frame.logIndex === undefined ? total : Math.min(total, Math.floor(frame.logIndex / step));
    this.trail.geometry.setDrawRange(0, end * 5 * 6);
  }

  #tracking(frame, on, labels) {
    const { control, ego, vehicle } = frame;
    const icr = [];
    const lines = [];
    if (on && ego && frame.moving) {
      const yellow = C(COLORS.warning);
      if (Math.abs(ego.delta) > 0.01) {
        const R = vehicle.wheelbase / Math.tan(ego.delta);
        if (Math.abs(R) < 40) {
          const c = { x: ego.x - R * Math.sin(ego.theta), y: ego.y + R * Math.cos(ego.theta) };
          icr.push({ points: circlePoints(c.x, c.y, Math.abs(R), 120), closed: true, width: 0.04, color: yellow });
          // 四轮轴线交于同一瞬心
          const h = vehicle.track / 2;
          for (const [wx, wy] of [[0, 0], [vehicle.wheelbase, h], [vehicle.wheelbase, -h]]) {
            const w = { x: ego.x + wx * Math.cos(ego.theta) - wy * Math.sin(ego.theta), y: ego.y + wx * Math.sin(ego.theta) + wy * Math.cos(ego.theta) };
            lines.push({ points: seg(w, c), width: 0.028, color: yellow });
          }
          lines.push({ points: circlePoints(c.x, c.y, 0.09, 20), closed: true, width: 0.07, color: yellow });
          labels.set("icr", `瞬心  R ${Math.abs(R).toFixed(2)} m`, c.x, c.y, 0.3, "tag");
        }
      }
      const ref = control?.projection?.ref;
      if (ref) lines.push({ points: circlePoints(ref.x, ref.y, 0.07, 16), closed: true, width: 0.06, color: C(0xffffff) });
      if (control?.target) {
        const t = control.target;
        lines.push({ points: seg(ego, t), width: 0.04, color: C(0x8fc4ff) });
        lines.push({ points: circlePoints(t.x, t.y, 0.12, 20), closed: true, width: 0.09, color: C(COLORS.forward) });
        labels.set("ld", `前视点  ${control.lookahead.toFixed(2)} m`, t.x, t.y, 0.3, "tag");
      }
    }
    if (icr.length || this.icr.mesh.visible) this.icr.set(icr);
    if (lines.length || this.trackLines.mesh.visible) this.trackLines.set(lines);
  }

  #egoOutline(frame) {
    const on = frame.egoInvalid || frame.egoHover;
    if (!on) {
      this.egoLines.mesh.visible = false;
      return;
    }
    this.egoLines.set([{ points: vehicleFootprint(frame.vehicle, frame.ego, 0.18).points, closed: true, width: 0.07, color: C(frame.egoInvalid ? COLORS.danger : 0xffffff) }]);
  }

  /** 按当前前轮转角外推车尾两侧的行驶轨迹 */
  #rearGuides(ego, vehicle) {
    const lines = [];
    const kappa = Math.tan(ego.delta || 0) / vehicle.wheelbase;
    const place = (s, side) => {
      // 倒车弧长 s 处的后轴位姿，再取车尾角点
      const th = -kappa * s;
      const x = Math.abs(kappa) < 1e-6 ? -s : Math.sin(th) / kappa;
      const y = Math.abs(kappa) < 1e-6 ? 0 : (1 - Math.cos(th)) / kappa;
      const lx = -vehicle.rearOverhang;
      const ly = side * (vehicle.width / 2 + 0.05);
      const X = x + lx * Math.cos(th) - ly * Math.sin(th);
      const Y = y + lx * Math.sin(th) + ly * Math.cos(th);
      return { x: ego.x + X * Math.cos(ego.theta) - Y * Math.sin(ego.theta), y: ego.y + X * Math.sin(ego.theta) + Y * Math.cos(ego.theta) };
    };
    const zones = [[0.12, 0.6, COLORS.danger], [0.6, 1.6, COLORS.warning], [1.6, 3.6, COLORS.ok]];
    for (const [a, b, color] of zones) {
      for (const side of [1, -1]) {
        const points = [];
        for (let i = 0; i <= 12; i += 1) points.push(place(a + ((b - a) * i) / 12, side));
        lines.push({ points, width: 0.05, color: C(color) });
      }
      lines.push({ points: seg(place(b, 1), place(b, -1)), width: 0.05, color: C(color) });
    }
    this.guides.set(lines);
  }
}

