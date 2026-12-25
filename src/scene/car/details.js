/**
 * 车身覆盖件细节：玻璃、门缝、灯具、格栅、裙边、雷达探头……
 * 全部按型线推导轮廓后投影到曲面，因此同一套代码适用于所有车型。
 */

import * as THREE from "three";
import { circle, lerp, roundedPolygon, roundedRect } from "../geo/curves.js";
import { cornerView, SurfaceProjector, VIEWS } from "../geo/project.js";
import { matrix, PartBin, softBox } from "../geo/parts.js";
import { ultrasonicLayout } from "../../model/vehicle.js";
import { buildBody } from "./body.js";

const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));

/** 光滑闭合轮廓向内偏移 */
function inset(outline, dist) {
  const n = outline.length;
  let area = 0;
  for (let i = 0; i < n; i += 1) {
    const a = outline[i];
    const b = outline[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const s = area > 0 ? 1 : -1;
  return outline.map((p, i) => {
    let a = outline[(i + n - 1) % n];
    let b = outline[(i + 1) % n];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) {
      a = outline[(i + n - 2) % n];
      b = outline[(i + 2) % n];
    }
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [p[0] - (s * (b[1] - a[1]) * dist) / l, p[1] + (s * (b[0] - a[0]) * dist) / l];
  });
}

/**
 * @param {object} design  designs.js 中的型线表
 * @param {{hero?: boolean, level?: number}} options
 *   hero 为本车：玻璃开孔可见座舱，带雷达探头；否则为社会车辆，深色隐私玻璃
 */
export function buildShell(design, { hero = false, level = 3 } = {}) {
  const body = buildBody(design, level);
  const d = body.design;
  const { zc, yc, front, wheelbase: wb, archRadius: ra, wheelRadius: rw } = d;
  const S = new SurfaceProjector(body);
  const bin = new PartBin();
  const cuts = [];
  const glassKey = hero ? "glass" : "privacy";

  const pane = (outline, view, { frit = 0.024, pair = false } = {}) => {
    const add = (m, g) => (pair ? bin.addPair(m, g) : bin.add(m, g));
    const inner = inset(outline, frit);
    add("gloss", S.patch(outline, view, { offset: 0.0025, hole: hero ? inner : null }));
    if (hero) {
      add("glass", S.patch(inner, view, { offset: 0.002 }));
      cuts.push([inset(outline, frit * 0.55), view, pair]);
    } else {
      add(glassKey, S.patch(inner, view, { offset: 0.0034 }));
    }
  };

  // —— 侧窗：下沿随腰线，上沿随车顶边梁 ——
  const w = d.window;
  const lower = (x) => zc.belt(x) + 0.016;
  const upper = (x) => zc.rail(x) - 0.052;
  let xf = w.front;
  while (upper(xf) - lower(xf) < 0.02) xf -= 0.01;
  let xr = w.rear;
  while (upper(xr) - lower(xr) < 0.05) xr += 0.01;
  const dlo = roundedPolygon(
    [
      ...range(xr, xf, 26).map((x, i) => [x, lower(x), i === 0 ? 0.05 : i === 26 ? 0.012 : 0]),
      ...range(xf, xr, 26).map((x, i) => [x + (i === 26 ? 0.03 : 0), Math.max(upper(x), lower(x) + 0.014), i === 26 ? 0.07 : 0]),
    ],
    0,
    6,
  );
  pane(dlo, VIEWS.left, { frit: 0.02, pair: true });
  for (const [x, width] of [[w.pillar, 0.075], [w.quarter, 0.03]]) {
    if (upper(x) - lower(x) < 0.1) continue;
    const lean = x === w.quarter ? 0.05 : 0.012;
    bin.addPair("gloss", S.strip([[x, lower(x)], [x - lean, upper(x)]], VIEWS.left, { width, offset: 0.0042 }));
  }
  // 窗沿饰条
  bin.addPair(hero ? "gloss" : "chrome", S.strip(range(xr + 0.02, xf, 30).map((x) => [x, lower(x) - 0.004]), VIEWS.left, { width: 0.011, offset: 0.004 }));

  // —— 前风挡 / 天窗 / 后风挡 ——
  const acrossTop = (x, y, bow, dir) => range(-1, 1, 14).map((f) => [x + bow * (1 - f * f), dir * f * y]);
  const ws = d.windshield;
  const edge = (x) => yc.rail(x) - 0.052;
  const windshield = [
    ...acrossTop(ws.base - 0.03, edge(ws.base - 0.03), 0.1, 1),
    ...range(ws.base - 0.03, ws.top, 12).slice(1, -1).map((x) => [x, edge(x)]),
    ...acrossTop(ws.top, edge(ws.top), 0.05, -1),
    ...range(ws.top, ws.base - 0.03, 12).slice(1, -1).map((x) => [x, -edge(x)]),
  ];
  pane(windshield, VIEWS.top, { frit: 0.03 });
  const rg = d.rearGlass;
  if (rg.vertical) {
    const xb = -d.rearOverhang + 0.06;
    const z0 = zc.belt(xb) + 0.05;
    const z1 = zc.center(rg.top) - 0.16;
    pane(roundedPolygon([[-yc.rail(xb) + 0.045, z0], [yc.rail(xb) - 0.045, z0], [yc.rail(rg.top) - 0.085, z1], [-yc.rail(rg.top) + 0.085, z1]], 0.06), VIEWS.rear, { frit: 0.03 });
  } else {
    pane(
      [
        ...acrossTop(rg.base, edge(rg.base) - 0.01, -0.09, -1),
        ...range(rg.base, rg.top, 10).slice(1, -1).map((x) => [x, -edge(x)]),
        ...acrossTop(rg.top, edge(rg.top), -0.02, 1),
        ...range(rg.top, rg.base, 10).slice(1, -1).map((x) => [x, edge(x)]),
      ],
      VIEWS.top,
      { frit: 0.03 },
    );
  }
  if (d.glassRoof) {
    const a = rg.top + 0.045;
    const b = ws.top - 0.03;
    pane([
      ...acrossTop(b, edge(b), 0.05, 1),
      ...range(b, a, 10).slice(1, -1).map((x) => [x, edge(x)]),
      ...acrossTop(a, edge(a), -0.02, -1),
      ...range(a, b, 10).slice(1, -1).map((x) => [x, -edge(x)]),
    ], VIEWS.top, { frit: 0.03 });
    const mid = (a + b) / 2 - 0.02;
    bin.add("gloss", S.strip([[mid, -edge(mid) + 0.02], [mid, edge(mid) - 0.02]], VIEWS.top, { width: 0.09, offset: 0.0042 }));
  }

  // —— 分缝线 ——
  const seam = (line, view, closed = false) => S.strip(line, view, { width: 0.0075, offset: 0.0016, closed });
  const D = d.doors;
  const sillZ = zc.sill(wb / 2) + 0.105;
  const belt = (x) => zc.belt(x) + 0.004;
  bin.addPair("seam", seam([[D.front + 0.02, belt(D.front)], [D.front, belt(D.front) - 0.2], [D.front - 0.05, sillZ + 0.09], [D.front - 0.1, sillZ + 0.02], [D.front - 0.17, sillZ], [D.split, sillZ - 0.004]], VIEWS.left));
  bin.addPair("seam", seam([[D.split + 0.03, belt(D.split)], [D.split, sillZ - 0.004]], VIEWS.left));
  const arcR = ra + 0.075;
  const arcPts = range(0.28, 1.12, 9).map((a) => [arcR * Math.cos(a), rw + arcR * Math.sin(a)]);
  bin.addPair("seam", seam([[D.split, sillZ - 0.004], [arcPts[0][0] + 0.06, sillZ + 0.004], ...arcPts, [D.rear - 0.12, belt(D.rear - 0.12)]], VIEWS.left));
  const hood = (x) => yc.rail(x) + 0.012;
  const hx0 = ws.base + 0.04;
  const hx1 = front - d.setback.nose - 0.02;
  bin.add("seam", seam([
    ...range(hx0, hx1, 12).map((x) => [x, hood(x)]),
    ...range(1, -1, 14).slice(1, -1).map((f) => [hx1 + d.setback.nose * 0.72 * (1 - Math.abs(f) ** 2.4), f * hood(hx1)]),
    ...range(hx1, hx0, 12).map((x) => [x, -hood(x)]),
  ], VIEWS.top));
  // 雨刮槽
  bin.add("trim", S.strip(acrossTop(ws.base + 0.015, edge(ws.base) + 0.02, 0.105, 1), VIEWS.top, { width: 0.05, offset: 0.003 }));
  // 尾门
  const tx = -d.rearOverhang + d.setback.tail;
  const tb = zc.shoulder(tx) - 0.16;
  const ty = yc.belt(tx) - 0.06;
  bin.add("seam", seam([[-ty, zc.belt(tx) - 0.01], [-ty + 0.03, tb + 0.05], [-ty + 0.08, tb], [ty - 0.08, tb], [ty - 0.03, tb + 0.05], [ty, zc.belt(tx) - 0.01]], VIEWS.rear));

  // —— 门把手 ——
  for (const x of [D.split + 0.17, D.rear + 0.2]) {
    const z = zc.belt(x) - 0.095;
    bin.addPair("seam", S.patch(roundedRect(x, z, 0.205, 0.04, 0.02), VIEWS.left, { offset: 0.001 }));
    bin.addPair(hero ? "paint" : "chrome", S.patch(roundedRect(x, z, 0.19, 0.026, 0.013), VIEWS.left, { offset: 0.004, dome: 0.006 }));
  }

  // —— 下裙边与 SUV 护板 ——
  const s0 = ra + 0.03;
  const s1 = wb - ra - 0.03;
  bin.addPair("trim", S.patch(roundedPolygon([...range(s0, s1, 10).map((x) => [x, zc.sill(x) + 0.012]), ...range(s1, s0, 10).map((x) => [x, zc.sill(x) + (d.cladding ? 0.12 : 0.062)])]), VIEWS.left, { offset: 0.003 }));
  if (d.cladding) {
    for (const cx of [0, wb]) {
      bin.addPair("trim", S.strip(range(-0.12, Math.PI + 0.12, 26).map((a) => [cx + (ra + 0.034) * Math.cos(a), rw + (ra + 0.034) * Math.sin(a)]), VIEWS.left, { width: 0.062, offset: 0.004 }));
    }
  }
  if (d.rails) {
    for (const s of [1, -1]) {
      bin.add("chrome", softBox([d.windshield.top - d.rearGlass.top - 0.25, 0.028, 0.026], { sharp: 0.6, cuts: [8, 1, 1], shape: (x, y, z) => [x, y, z - (Math.abs(x) > 0.9 ? 1.6 : 0)] }),
        matrix({ at: [(d.windshield.top + d.rearGlass.top) / 2 - 0.02, s * (yc.rail(0.4) - 0.015), zc.rail(0.5) + 0.022] }));
    }
  }

  addFace(bin, S, d, hero);
  addTail(bin, S, d, hero);
  addMirrors(bin, d, hero);
  if (hero) addSensors(bin, S, d);
  addUnderbody(bin, d);

  // 开孔放在最后：前面的投影都需要完整曲面
  for (const [outline, view, pair] of cuts) {
    S.cut(outline, view);
    if (pair) S.cut(outline.map(([a, b]) => [a, b]), { u: [1, 0, 0], v: [0, 0, 1], d: [0, 1, 0] });
  }
  bin.add("paint", { position: S.position, normal: S.normal });
  return { design: d, parts: bin.build() };
}

/** 前脸：灯组、进气口、格栅、牌照 */
function addFace(bin, S, d, hero) {
  const nx = d.nose[4] - d.setback.nose; // 前角 x
  const zl = d.zc.belt(nx) - 0.055; // 灯组高度
  const y = d.yc.belt(nx);
  const view = cornerView([nx, y, zl], 0.7);
  const zs = d.zc.sill(nx);
  if (d.face === "ev") {
    const lens = roundedPolygon([[-0.33, -0.024], [-0.05, -0.034], [0.17, 0.006], [0.285, 0.062], [0.27, 0.078], [0.1, 0.045], [-0.33, 0.018]], 0.02);
    bin.addPair("lens", S.patch(lens, view, { offset: 0.003, maxEdge: 0.03 }));
    bin.addPair("drl", S.strip([[-0.33, 0.008], [-0.05, 0.014], [0.1, 0.034], [0.262, 0.069]], view, { width: 0.011, offset: 0.006, step: 0.015 }));
    for (const [u, v] of [[-0.13, -0.011], [-0.06, -0.011], [0.01, -0.004]]) bin.addPair("lamp", S.patch(circle(u, v, 0.0135, 14), view, { offset: 0.006 }));
    // 贯穿式前灯带
    const zb = zl + 0.012;
    bin.add("lens", S.patch(roundedRect(0, zb, 0.98, 0.032, 0.016), VIEWS.front, { offset: 0.0028 }));
    bin.add("drl", S.strip([[-0.47, zb], [0.47, zb]], VIEWS.front, { width: 0.009, offset: 0.0055 }));
    // 下进气口 + 主动格栅叶片
    bin.add("trim", S.patch(roundedPolygon([[-0.5, zs + 0.05], [0.5, zs + 0.05], [0.6, zs + 0.155], [-0.6, zs + 0.155]], 0.04), VIEWS.front, { offset: 0.003 }));
    for (const k of [0.08, 0.103, 0.126]) bin.add("seamLight", S.strip([[-0.46, zs + k], [0.46, zs + k]], VIEWS.front, { width: 0.007, offset: 0.006 }));
    // 两侧气帘
    bin.addPair("trim", S.patch(roundedPolygon([[-0.02, -0.3], [0.035, -0.31], [0.06, -0.15], [0.02, -0.14]], 0.015), view, { offset: 0.003 }));
  } else {
    const h = Math.min(0.12, zl * 0.15);
    const lens = roundedPolygon([[-0.24, -h * 0.55], [0.06, -h * 0.75], [0.25, 0.01], [0.27, h * 0.42], [-0.24, h * 0.4]], 0.028);
    bin.addPair("lens", S.patch(lens, view, { offset: 0.003, maxEdge: 0.03 }));
    bin.addPair("drlOff", S.strip([[-0.22, -h * 0.4], [0.05, -h * 0.56], [0.22, 0.02], [0.24, h * 0.3]], view, { width: 0.012, offset: 0.006, step: 0.015 }));
    for (const u of [-0.15, -0.04]) bin.addPair("chrome", S.patch(circle(u, -h * 0.05, h * 0.27, 18), view, { offset: 0.006 }));
    const gz = (zl + zs + 0.2) / 2 + 0.03;
    const gh = zl - zs - 0.16;
    const grille = roundedPolygon([[-0.33, gz - gh / 2], [0.33, gz - gh / 2], [0.46, gz + gh * 0.36], [0.42, gz + gh / 2], [-0.42, gz + gh / 2], [-0.46, gz + gh * 0.36]], 0.035);
    bin.add("trim", S.patch(grille, VIEWS.front, { offset: 0.003 }));
    bin.add("chrome", S.strip(grille, VIEWS.front, { width: 0.014, offset: 0.006, closed: true }));
    const bars = Math.max(3, Math.round(gh / 0.045));
    for (let i = 1; i < bars; i += 1) {
      const t = i / bars;
      const half = lerp(0.33, 0.445, t) - 0.025;
      bin.add("seamLight", S.strip([[-half, gz - gh / 2 + gh * t], [half, gz - gh / 2 + gh * t]], VIEWS.front, { width: 0.01, offset: 0.006 }));
    }
    bin.add("chrome", S.patch(circle(0, gz + gh * 0.2, 0.052, 24), VIEWS.front, { offset: 0.012, dome: 0.006 }));
    bin.add("trim", S.patch(roundedPolygon([[-0.56, zs + 0.035], [0.56, zs + 0.035], [0.62, zs + 0.1], [-0.62, zs + 0.1]], 0.025), VIEWS.front, { offset: 0.003 }));
  }
  plate(bin, S, VIEWS.front, zs + (d.face === "ev" ? 0.235 : 0.2), hero);
}

/** 车尾：贯穿尾灯 / 分体尾灯、扩散器、牌照 */
function addTail(bin, S, d, hero) {
  const tx = d.tail[4] + d.setback.tail;
  const zl = d.zc.shoulder(tx) + 0.035;
  const y = d.yc.shoulder(tx);
  const zs = d.zc.sill(tx);
  const view = cornerView([tx, y, zl], 0.7, -1);
  if (d.face === "ev") {
    bin.add("lens", S.patch(roundedRect(0, zl, 1.24, 0.058, 0.02), VIEWS.rear, { offset: 0.003 }));
    bin.addPair("lens", S.patch(roundedPolygon([[-0.25, -0.029], [0.06, -0.029], [0.24, 0.0], [0.26, 0.026], [0.06, 0.032], [-0.25, 0.029]], 0.012), view, { offset: 0.0032, maxEdge: 0.03 }));
    bin.add("tail", S.strip([[-0.62, zl + 0.012], [0.62, zl + 0.012]], VIEWS.rear, { width: 0.014, offset: 0.006 }));
    bin.addPair("tail", S.strip([[-0.22, 0.012], [0.06, 0.013], [0.235, 0.014]], view, { width: 0.014, offset: 0.0062, step: 0.015 }));
    bin.addPair("brake", S.strip([[-0.2, -0.011], [0.06, -0.011]], view, { width: 0.018, offset: 0.0062, step: 0.015 }));
    bin.addPair("turn", S.strip([[0.075, -0.011], [0.19, 0.0]], view, { width: 0.012, offset: 0.0062, step: 0.015 }));
    for (const s of [1, -1]) bin.add("reverse", S.strip([[s * 0.34, zl - 0.011], [s * 0.5, zl - 0.011]], VIEWS.rear, { width: 0.016, offset: 0.006 }));
    bin.add("brake", S.strip([[-0.16, d.zc.center(-d.rearOverhang) - 0.012], [0.16, d.zc.center(-d.rearOverhang) - 0.012]], VIEWS.rear, { width: 0.008, offset: 0.004 }));
  } else {
    const h = 0.085;
    bin.addPair("tailOff", S.patch(roundedPolygon([[-0.24, -h * 0.35], [0.05, -h * 0.75], [0.24, -h * 0.1], [0.25, h * 0.45], [0.05, h * 0.5], [-0.24, h * 0.42]], 0.022), view, { offset: 0.004, maxEdge: 0.03 }));
    bin.addPair("lens", S.strip([[-0.22, 0.0], [0.05, -0.006], [0.22, 0.014]], view, { width: 0.02, offset: 0.0065, step: 0.02 }));
    bin.add("chrome", S.strip([[-0.5, zl - 0.03], [0.5, zl - 0.03]], VIEWS.rear, { width: 0.016, offset: 0.006 }));
  }
  bin.add("trim", S.patch(roundedPolygon([[-0.5, zs + 0.02], [0.5, zs + 0.02], [0.57, zs + 0.135], [-0.57, zs + 0.135]], 0.03), VIEWS.rear, { offset: 0.003 }));
  for (const s of [1, -1]) bin.add("reflector", S.strip([[s * 0.4, zs + 0.165], [s * 0.56, zs + 0.165]], VIEWS.rear, { width: 0.018, offset: 0.004 }));
  plate(bin, S, VIEWS.rear, lerp(zs + 0.135, zl, 0.5), hero);
}

function plate(bin, S, view, z, hero) {
  bin.add("trim", S.patch(roundedRect(0, z, 0.47, 0.165, 0.016), view, { offset: 0.004 }));
  bin.add(hero ? "plateEv" : "plate", S.patch(roundedRect(0, z, 0.44, 0.14, 0.01), view, { offset: 0.009 }));
}

function addMirrors(bin, d, hero) {
  const x = d.window.front - 0.1;
  const z = d.zc.belt(x) + 0.065;
  const y = d.yc.belt(x);
  const cap = (px, py, pz) => {
    const taper = 1 - 0.22 * (px + 1) * 0.5;
    return [px * (1 - 0.1 * Math.abs(pz)) - py * 0.18, py * taper, pz * taper * (py > 0 ? 0.9 : 0.8) + (px > 0 ? -0.05 : 0)];
  };
  for (const s of [1, -1]) {
    const shape = (px, py, pz) => {
      const q = cap(px, s * py, pz);
      return [q[0], s * q[1], q[2]];
    };
    bin.add("paint", softBox([0.125, 0.2, 0.125], { sharp: 0.7, shape }), matrix({ at: [x, s * (y + 0.115), z] }));
    bin.add("gloss", softBox([0.012, 0.165, 0.095], { sharp: 0.8, shape: (a, b, c) => [a, b, c * 0.96] }), matrix({ at: [x - 0.068 - 0.0, s * (y + 0.12), z - 0.002], rot: [0, 0, s * 0.1] }));
    bin.add("gloss", softBox([0.07, 0.13, 0.032], { sharp: 0.8 }), matrix({ at: [x + 0.012, s * (y + 0.02), z - 0.052] }));
    if (hero) bin.add("turn", softBox([0.012, 0.075, 0.008], { sharp: 1, level: 1 }), matrix({ at: [x + 0.052, s * (y + 0.15), z - 0.004], rot: [0, 0, -s * 0.22] }));
  }
}

/** 12 路超声波探头 + 环视摄像头，位置取自感知模块的真实布置 */
function addSensors(bin, S, d) {
  const layout = ultrasonicLayout({ wheelbase: d.wheelbase, frontOverhang: d.front - d.wheelbase, rearOverhang: d.rearOverhang, length: d.length, width: d.width });
  const spot = (view, u, v) => {
    bin.add("trim", S.patch(circle(u, v, 0.02, 16), view, { offset: 0.002 }));
    bin.add("sensor", S.patch(circle(u, v, 0.0125, 14), view, { offset: 0.004, dome: 0.002 }));
  };
  for (const s of layout) {
    if (s.kind === "APA") {
      const right = s.y < 0;
      const view = right ? { u: [1, 0, 0], v: [0, 0, 1], d: [0, 1, 0] } : VIEWS.left;
      spot(view, s.x, 0.52);
    } else {
      const isFront = s.x > 0;
      const z = isFront ? 0.5 : 0.6;
      const corner = Math.abs(s.y) > d.width * 0.3;
      if (!corner) spot(isFront ? VIEWS.front : VIEWS.rear, s.y, z);
      else spot(isFront ? VIEWS.front : VIEWS.rear, Math.sign(s.y) * 0.64, z);
    }
  }
  bin.add("sensor", S.patch(circle(0, d.zc.shoulder(d.front - 0.2) - 0.085, 0.014, 16), VIEWS.front, { offset: 0.004, dome: 0.003 }));
  bin.add("sensor", S.patch(circle(0, 0.79, 0.012, 16), VIEWS.rear, { offset: 0.006, dome: 0.003 }));
}

/** 底护板与四个轮腔，遮住车身内部 */
function addUnderbody(bin, d) {
  const { wheelbase: wb, archRadius: ra, wheelRadius: rw } = d;
  const zf = d.zc.sill(wb / 2);
  const halfW = d.width / 2 - 0.1;
  const slab = (x0, x1, hw, z) => bin.add("cavity", new THREE.BoxGeometry(x1 - x0, hw * 2, 0.05), matrix({ at: [(x0 + x1) / 2, 0, z] }));
  slab(ra * 1.05, wb - ra * 1.05, halfW, zf + 0.03);
  slab(-d.rearOverhang + 0.14, ra, halfW - 0.3, zf + 0.09);
  slab(wb - ra, d.front - 0.2, halfW - 0.3, zf + 0.03);
  slab(-d.rearOverhang + 0.2, -ra * 1.05, halfW - 0.12, d.zc.sill(-d.rearOverhang) + 0.05);
  slab(wb + ra * 1.05, d.front - 0.26, halfW - 0.14, d.zc.sill(d.front) + 0.05);
  for (const x of [0, wb]) {
    for (const s of [1, -1]) {
      const y0 = d.yc.sill(x) - 0.03;
      const len = 0.36;
      // theta 从 +z（向上）起算，开口朝下
      const well = new THREE.CylinderGeometry(ra, ra, len, 36, 1, true, -Math.PI / 2 - 0.35, Math.PI + 0.7);
      bin.add("cavity", well, matrix({ at: [x, s * (y0 - len / 2), rw], rot: [0, 0, 0] }));
      const back = new THREE.CircleGeometry(ra, 36, -0.35, Math.PI + 0.7).rotateX(Math.PI / 2);
      bin.add("cavity", back, matrix({ at: [x, s * (y0 - len), rw] }));
    }
  }
}
