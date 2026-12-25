/**
 * 三维舞台：渲染器、灯光、镜头、拾取与后期。
 * 对 app.js 只暴露 render(frame)、pick()、setView() 等少量接口。
 */

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { pointInPolygon } from "../core/geometry.js";
import { parkedCars } from "../model/parkingLot.js";
import { centerOffset } from "../model/vehicle.js";
import { EgoCar } from "./car/ego.js";
import { Fleet } from "./car/fleet.js";
import { LotModel } from "./lot/lotModel.js";
import { softShadowPlane } from "./lot/graphics.js";
import { Overlays } from "./overlays.js";
import { createStudioEnvironment } from "./studio.js";

const DEG = Math.PI / 180;
const BACKDROP = { day: "#eceef1", night: "#0e0f12" };
/** 镜头预设：az 为相机相对目标的方位（0 = 东，-90 = 南），el 为仰角 */
const VIEWS = {
  overview: { az: -80, el: 50 },
  top: { az: -90, el: 89.5 },
  follow: { az: -60, el: 30, dist: 17 },
};

export class SceneRenderer {
  constructor(canvas, lot, { onProgress } = {}) {
    this.canvas = canvas;
    this.lot = lot;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.scene = new THREE.Scene();
    this.root = new THREE.Group(); // 仿真坐标系：x 东、y 北、z 上
    this.root.rotation.x = -Math.PI / 2;
    this.scene.add(this.root);
    this.camera = new THREE.PerspectiveCamera(26, 1, 1, 520);
    this.rearCamera = new THREE.PerspectiveCamera(92, 16 / 9, 0.05, 80);
    this.camera.layers.enable(1);
    this.rearCamera.layers.enable(2);

    this.env = { day: createStudioEnvironment(this.renderer, "day"), night: createStudioEnvironment(this.renderer, "night") };
    this.night = 0;
    this.nightGoal = 0;
    this.xray = 0;
    this.xrayGoal = 0;

    this.fleet = new Fleet();
    this.lotModel = new LotModel(lot);
    this.ego = new EgoCar();
    const d = this.ego.design;
    this.egoShadow = softShadowPlane(d.length - 0.25, d.width - 0.1, 0.34, 0.85, 0.5);
    this.egoShadow.position.z = 0.009;
    this.overlays = new Overlays(this.ego.sprung.children.find((m) => m.name === "paint").geometry);
    this.root.add(this.fleet.group, this.lotModel.group, this.ego.group, this.egoShadow, this.overlays.group);
    this.#lights();
    this.labels = new LabelLayer(canvas.parentElement);

    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.09, minDistance: 5, maxDistance: 260, maxPolarAngle: 86 * DEG, zoomToCursor: true, screenSpacePanning: false });

    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.2, 0.5, 1.5);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.pipTarget = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.pipQuad = new FullScreenQuad(new THREE.MeshBasicMaterial({ map: this.pipTarget.texture, depthTest: false, depthWrite: false }));
    this.insets = { left: 0, right: 0, top: 0, bottom: 0 };
    this.view = "overview";
    this.time = 0;
    this.quality = Math.min(2, window.devicePixelRatio || 1);
    this.slow = 0;
    this.sceneVersion = -1;
    this.pose = null;
    this.pip = null;
    this.#applyNight(0);
    onProgress?.(1);
  }

  #lights() {
    this.sun = new THREE.DirectionalLight(0xfff9f1, 3.4);
    this.sun.position.set(25 - 24, 40, -15.3 + 17);
    this.sun.target.position.set(25, 0, -15.3);
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.mapSize.set(4096, 4096);
    Object.assign(s.camera, { left: -31, right: 31, top: 23, bottom: -23, near: 8, far: 90 });
    s.bias = -0.0004;
    s.normalBias = 0.035;
    s.radius = 3.2;
    this.fill = new THREE.HemisphereLight(0xf2f5ff, 0xb9b4aa, 0.55);
    this.scene.add(this.sun, this.sun.target, this.fill);
  }

  // ———————————————— 外观状态 ————————————————

  setNight(on) {
    this.nightGoal = on ? 1 : 0;
  }

  setXray(on) {
    this.xrayGoal = on ? 1 : 0;
  }

  #applyNight(t) {
    const day = 1 - t;
    this.scene.environment = t < 0.5 ? this.env.day : this.env.night;
    // 切换环境贴图的瞬间把强度压低，避免闪变
    const dip = 1 - 0.55 * Math.sin(t * Math.PI);
    this.scene.environmentIntensity = (t < 0.5 ? 0.62 : 0.8) * dip;
    this.sun.intensity = 2.5 * day + 0.16 * t;
    this.sun.color.set(0xfff9f1).lerp(new THREE.Color(0x9db8ff), t);
    this.fill.intensity = 0.3 * day + 0.05 * t;
    const a = new THREE.Color(BACKDROP.day);
    this.scene.background = undoNeutral(a.lerp(new THREE.Color(BACKDROP.night), t));
    this.bloom.strength = 0.05 + 0.2 * t;
    this.bloom.threshold = 2.4 - 1.45 * t;
    this.lotModel.setNight(t);
    this.shadowDirty = true;
  }

  // ———————————————— 尺寸与镜头 ————————————————

  resize() {
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    this.width = w;
    this.height = h;
    this.renderer.setPixelRatio(this.quality);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.quality);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.#viewOffset();
    if (!this.userMoved || !this.pose) this.setView(this.view, true);
  }

  setInsets(insets) {
    const same = Object.keys(insets).every((k) => Math.abs(insets[k] - this.insets[k]) < 1);
    if (same) return;
    this.insets = insets;
    if (!this.width) return;
    this.#viewOffset();
    if (!this.userMoved) this.setView(this.view, !this.started);
  }

  /** 面板遮住的区域不算画面：把光心移到剩余区域中央 */
  #viewOffset() {
    const { left, right, top, bottom } = this.insets;
    this.camera.setViewOffset(this.width, this.height, (right - left) / 2, (bottom - top) / 2, this.width, this.height);
    this.camera.updateProjectionMatrix();
  }

  /** 使整座沙盘恰好落入可视区域所需的距离 */
  #fit(az, el, region = [-0.9, -1.2, this.lot.width + 1.3, this.lot.height + 0.9]) {
    const { left, right, top, bottom } = this.insets;
    const w = Math.max(80, this.width - left - right - 36);
    const h = Math.max(80, this.height - top - bottom - 28);
    const dir = spherical(az, el);
    const fwd = dir.clone().negate();
    const side = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    if (side.lengthSq() < 0.5) side.set(1, 0, 0);
    const up = new THREE.Vector3().crossVectors(side, fwd);
    const f = this.height / 2 / Math.tan((this.camera.fov * DEG) / 2);
    const [x0, y0, x1, y1] = region;
    const target = new THREE.Vector3((x0 + x1) / 2, 0, -(y0 + y1) / 2);
    const corners = [];
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [0, 1.6]) corners.push(new THREE.Vector3(x, z, -y));
    const measure = (dist, t) => {
      const box = [Infinity, -Infinity, Infinity, -Infinity];
      for (const c of corners) {
        const r = c.clone().sub(t);
        const depth = dist + r.dot(fwd);
        const x = (r.dot(side) / depth) * f;
        const y = (r.dot(up) / depth) * f;
        box[0] = Math.min(box[0], x);
        box[1] = Math.max(box[1], x);
        box[2] = Math.min(box[2], y);
        box[3] = Math.max(box[3], y);
      }
      return box;
    };
    let dist = 60;
    for (let i = 0; i < 24; i += 1) {
      const b = measure(dist, target);
      dist *= Math.max((b[1] - b[0]) / w, (b[3] - b[2]) / h) ** 0.9;
      const k = dist / f;
      target.addScaledVector(side, ((b[0] + b[1]) / 2) * k * 0.7);
      // 沿地面方向修正，使目标点保持在地坪上
      const ground = new THREE.Vector3(up.x, 0, up.z);
      const g = ground.length();
      if (g > 0.05) target.addScaledVector(ground.divideScalar(g), (((b[2] + b[3]) / 2) * k * 0.7) / Math.max(0.35, g));
    }
    return { target, dist };
  }

  /** 用户开始拖动或缩放镜头：中止自动运镜，此后不再自动取景 */
  takeOver() {
    this.flight = null;
    this.userMoved = true;
  }

  setView(name, instant = false) {
    this.view = name;
    this.userMoved = false;
    if (name === "rear") return;
    const v = VIEWS[name];
    let goal;
    if (name === "follow") {
      const p = this.pose || { x: 3, y: 21, theta: 0 };
      const az = p.theta / DEG + 215;
      goal = { target: this.#egoTarget(p), az, el: v.el, dist: v.dist };
    } else {
      // 升维展开时压低视角，才看得出高度
      const el = name === "overview" && this.lifted ? 30 : v.el;
      goal = { ...this.#fit(v.az, el, (name === "overview" && this.focus) || undefined), az: v.az, el };
    }
    if (instant) {
      this.controls.target.copy(goal.target);
      this.camera.position.copy(goal.target).addScaledVector(spherical(goal.az, goal.el), goal.dist);
      this.camera.lookAt(goal.target);
      this.flight = null;
      return;
    }
    const off = this.camera.position.clone().sub(this.controls.target);
    const dist = off.length();
    const el = Math.asin(THREE.MathUtils.clamp(off.y / dist, -1, 1)) / DEG;
    let az = Math.atan2(-off.z, off.x) / DEG;
    az = goal.az + ((((az - goal.az + 180) % 360) + 360) % 360) - 180;
    this.flight = { t: 0, from: { target: this.controls.target.clone(), az, el, dist }, to: goal };
  }

  /** 全景镜头收拢到一组地面点（起点、目标、路径）；传 null 恢复整座沙盘 */
  setFocus(points) {
    if (points) {
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      const pad = 4.2;
      this.focus = [
        Math.max(-0.9, Math.min(...xs) - pad), Math.max(-1.2, Math.min(...ys) - pad),
        Math.min(this.lot.width + 1.3, Math.max(...xs) + pad), Math.min(this.lot.height + 0.9, Math.max(...ys) + pad),
      ];
    } else this.focus = null;
    if (this.view === "overview" && !this.userMoved) this.setView("overview");
  }

  setLifted(on) {
    this.lifted = on;
    if (this.view === "overview") this.setView("overview");
  }

  #egoTarget(p) {
    const d = 1.4;
    return new THREE.Vector3(p.x + d * Math.cos(p.theta), 0.5, -(p.y + d * Math.sin(p.theta)));
  }

  #camera(dt) {
    const F = this.flight;
    if (F) {
      F.t = Math.min(1, F.t + dt / 1.15);
      const k = F.t < 0.5 ? 4 * F.t ** 3 : 1 - (-2 * F.t + 2) ** 3 / 2;
      if (this.view === "follow" && this.pose) F.to.target = this.#egoTarget(this.pose);
      const target = F.from.target.clone().lerp(F.to.target, k);
      const mix = (key) => F.from[key] + (F.to[key] - F.from[key]) * k;
      this.controls.target.copy(target);
      this.camera.position.copy(target).addScaledVector(spherical(mix("az"), mix("el")), mix("dist"));
      this.camera.lookAt(target);
      if (F.t >= 1) this.flight = null;
      return;
    }
    if (this.view === "follow" && this.pose) {
      const next = this.#egoTarget(this.pose);
      const move = next.sub(this.controls.target).multiplyScalar(Math.min(1, dt * 6));
      this.controls.target.add(move);
      this.camera.position.add(move);
    }
    this.controls.update();
  }

  // ———————————————— 拾取 ————————————————

  #ray(px, py) {
    const ndc = new THREE.Vector2((px / this.width) * 2 - 1, 1 - (py / this.height) * 2);
    const r = new THREE.Raycaster();
    r.setFromCamera(ndc, this.camera);
    const o = r.ray.origin;
    const d = r.ray.direction;
    return { o: { x: o.x, y: -o.z, z: o.y }, d: { x: d.x, y: -d.z, z: d.y } };
  }

  /** 屏幕坐标 → 地面坐标、命中的车位（考虑车身高度）以及是否点到本车 */
  pick(px, py, egoPose, vehicle) {
    const { o, d } = this.#ray(px, py);
    const at = (z) => ({ x: o.x + (d.x * (z - o.z)) / d.z, y: o.y + (d.y * (z - o.z)) / d.z });
    const ground = d.z < -1e-4 ? at(0) : { x: -99, y: -99 };
    let slot = null;
    let ego = false;
    if (d.z < -1e-4) {
      const c = centerOffset(vehicle);
      for (let z = 1.4; z >= 0 && !slot && !ego; z -= 0.1) {
        const p = at(z);
        const dx = p.x - egoPose.x;
        const dy = p.y - egoPose.y;
        const lx = dx * Math.cos(egoPose.theta) + dy * Math.sin(egoPose.theta) - c;
        const ly = -dx * Math.sin(egoPose.theta) + dy * Math.cos(egoPose.theta);
        const slim = z > 0.95 ? 0.72 : 1;
        if (Math.abs(lx) < (vehicle.length / 2) * slim && Math.abs(ly) < vehicle.width / 2) ego = true;
        else slot = this.lot.slots.find((s) => (s.occupied || z < 0.05) && pointInPolygon(p.x, p.y, s.polygon)) || null;
      }
      if (!slot && !ego) slot = this.lot.slots.find((s) => pointInPolygon(ground.x, ground.y, s.polygon)) || null;
    }
    return { ...ground, slot, ego };
  }

  // ———————————————— 逐帧 ————————————————

  render(frame, dt) {
    this.started = true;
    this.time += dt;
    const t0 = performance.now();
    if (frame.sceneVersion !== this.sceneVersion) {
      this.sceneVersion = frame.sceneVersion;
      this.fleet.update(parkedCars(frame.lot));
      this.lotModel.sync(frame.obstacles);
      this.shadowDirty = true;
    }
    const approach = (key, goal, speed) => {
      const v = this[key];
      if (v === goal) return false;
      this[key] = Math.abs(goal - v) < 0.004 ? goal : v + Math.sign(goal - v) * Math.min(Math.abs(goal - v), dt * speed);
      return true;
    };
    if (approach("night", this.nightGoal, 1.4)) this.#applyNight(this.night);
    if (approach("xray", this.xrayGoal, 2.2)) {
      this.ego.setXray(this.xray);
      this.shadowDirty = true;
    }

    const e = frame.ego;
    const p = this.pose;
    if (!p || p.x !== e.x || p.y !== e.y || p.theta !== e.theta || p.delta !== e.delta) this.shadowDirty = true;
    this.pose = { x: e.x, y: e.y, theta: e.theta, delta: e.delta };
    this.ego.setPose(e, dt);
    const blink = frame.hazard && (this.time * 1.5) % 1 < 0.5 ? 1 : 0;
    this.ego.setLights({ brake: frame.braking, reverse: frame.gear === "R", turn: blink, night: this.night });
    const c = this.ego.design.length / 2 - this.ego.design.rearOverhang;
    this.egoShadow.position.x = e.x + c * Math.cos(e.theta);
    this.egoShadow.position.y = e.y + c * Math.sin(e.theta);
    this.egoShadow.rotation.z = e.theta;

    this.#camera(dt);
    const look = this.controls.target.clone().sub(this.camera.position);
    const plan = new THREE.Vector2(-look.x, look.z).normalize();
    const steep = -look.y / look.length() > 0.96;
    if (this.view !== "rear" && this.lotModel.updateWalls(plan, steep, dt)) this.shadowDirty = true;

    this.labels.begin();
    this.overlays.update(frame, this.time, dt, this.labels, this.height);
    if (this.shadowDirty) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowDirty = false;
    }

    const rear = this.view === "rear";
    if (rear || this.pip) this.#placeRearCamera();
    this.composer.passes[0].camera = rear ? this.rearCamera : this.camera;
    if (rear) {
      this.rearCamera.aspect = this.width / this.height;
      this.rearCamera.updateProjectionMatrix();
    }
    this.composer.render();
    if (this.pip && !rear) this.#renderPip();
    this.labels.commit(rear ? null : this.camera, this.root, this.width, this.height);
    this.#adapt(dt, performance.now() - t0);
  }

  #placeRearCamera() {
    const d = this.ego.design;
    const { x, y, theta } = this.pose;
    const back = -d.rearOverhang - 0.03;
    const px = x + back * Math.cos(theta);
    const py = y + back * Math.sin(theta);
    this.rearCamera.position.set(px, 0.92, -py);
    this.rearCamera.up.set(0, 1, 0);
    this.rearCamera.lookAt(px - 2.4 * Math.cos(theta), 0, -(py - 2.4 * Math.sin(theta)));
  }

  /** 倒车影像小窗：直接画进同一画布的角落，外框由 DOM 提供 */
  setPip(rect) {
    this.pip = rect;
  }

  #renderPip() {
    const { x, y, w, h } = this.pip;
    const r = this.renderer;
    this.rearCamera.aspect = w / h;
    this.rearCamera.updateProjectionMatrix();
    this.pipTarget.setSize(Math.round(w * this.quality), Math.round(h * this.quality));
    r.setRenderTarget(this.pipTarget);
    r.clear();
    r.render(this.scene, this.rearCamera);
    r.setRenderTarget(null);
    r.setScissorTest(true);
    r.setViewport(x, this.height - y - h, w, h);
    r.setScissor(x, this.height - y - h, w, h);
    this.pipQuad.render(r);
    r.setScissorTest(false);
    r.setViewport(0, 0, this.width, this.height);
  }

  /** 连续掉帧时逐级降低像素比 */
  #adapt(dt) {
    if (document.hidden || this.quality <= 1) return;
    this.slow = dt > 0.034 ? this.slow + 1 : Math.max(0, this.slow - 0.5);
    if (this.slow > 45) {
      this.slow = 0;
      this.quality = Math.max(1, this.quality - 0.25);
      const moved = this.userMoved;
      this.userMoved = true;
      this.resize();
      this.userMoved = moved;
    }
  }
}

function spherical(azDeg, elDeg) {
  const a = azDeg * DEG;
  const e = elDeg * DEG;
  return new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), -Math.sin(a) * Math.cos(e));
}

/** 求 Neutral 色调映射的逆，使场景背景与页面背景色严格一致 */
function undoNeutral(color) {
  const start = 0.76;
  const d = 1 - start;
  const peak = Math.max(color.r, color.g, color.b);
  let k = 1;
  if (peak > start) k = (d * d / (1 - Math.min(peak, 0.985)) - d + start) / peak;
  const c = new THREE.Color(color.r * k, color.g * k, color.b * k);
  const low = Math.min(c.r, c.g, c.b);
  const off = low < 0.04 ? Math.sqrt(low / 6.25) - low : 0.04;
  return new THREE.Color(c.r + off, c.g + off, c.b + off);
}

/** 跟随三维位置的 DOM 标签，保证文字始终清晰 */
class LabelLayer {
  constructor(parent) {
    this.el = document.createElement("div");
    this.el.className = "labels";
    parent.append(this.el);
    this.items = new Map();
  }

  begin() {
    for (const i of this.items.values()) i.used = false;
  }

  set(id, text, x, y, z, cls) {
    let i = this.items.get(id);
    if (!i) {
      i = { el: document.createElement("span"), p: new THREE.Vector3() };
      this.el.append(i.el);
      this.items.set(id, i);
    }
    i.used = true;
    i.p.set(x, y, z);
    if (i.text !== text) i.el.textContent = i.text = text;
    if (i.cls !== cls) i.el.className = i.cls = cls;
  }

  commit(camera, root, w, h) {
    for (const i of this.items.values()) {
      const show = i.used && camera;
      if (show) {
        const v = root.localToWorld(i.p.clone()).project(camera);
        i.el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -50%)`;
        i.el.hidden = v.z > 1;
      } else i.el.hidden = true;
    }
  }
}
