/**
 * 由型线表生成车身控制网格 (control cage)，再细分为光顺曲面。
 * 拓扑是一个下方开口的“盒子”：侧面 / 前脸 / 尾部共用环向网格，顶面封盖。
 * 纯数学，不依赖 three.js。
 */

import { lerp, profile, smoothstep } from "../geo/curves.js";
import { edgeKey, subdivide, toTriangles } from "../geo/subdiv.js";

const ROWS = ["sill", "lower", "mid", "shoulder", "belt", "glass", "rail"];
const RAIL = ROWS.length; // 行号 1..7；0 为向内翻边
const CROSS = [0, 0.42, 0.78, 1]; // 横向控制点位置（半宽比例）
const ARCH_COLUMNS = 7;
/** 三次 B 样条会把圆弧控制多边形向内收，按节距补偿 */
const ARCH_COMPENSATION = 1.075;

/** 把型线表编译成可求值的曲线 */
export function compileDesign(design) {
  const z = {};
  const y = {};
  for (const key of ["sill", "lower", "mid", "shoulder", "belt", "rail", "center"]) z[key] = profile(design.z[key]);
  for (const key of ["sill", "lower", "mid", "shoulder", "belt", "rail"]) y[key] = profile(design.y[key]);
  z.glass = (x) => lerp(z.belt(x), z.rail(x), 0.5);
  y.glass = (x) => lerp(y.belt(x), y.rail(x), 0.5) + 0.028 * smoothstep(0.05, 0.3, z.rail(x) - z.belt(x));
  return { ...design, zc: z, yc: y, archRadius: design.wheelRadius + 0.042, front: design.length - design.rearOverhang };
}

function buildColumns(d) {
  const { wheelbase: wb, wheelRadius: rw, archRadius: ra } = d;
  const cols = [];
  const arch = (cx) => {
    const zs = d.zc.sill(cx);
    const alpha = Math.asin((rw - zs) / ra);
    for (let i = 0; i < ARCH_COLUMNS; i += 1) {
      const t = i / (ARCH_COLUMNS - 1);
      const phi = Math.PI + alpha - t * (Math.PI + 2 * alpha);
      const end = i === 0 || i === ARCH_COLUMNS - 1;
      const r = end ? ra : ra * ARCH_COMPENSATION;
      cols.push({ x: cx + ra * 1.12 * (2 * t - 1), ax: cx + r * Math.cos(phi), az: rw + r * Math.sin(phi), corner: end });
    }
  };
  const rearArch = -ra * 1.12;
  cols.push({ end: "tail" });
  cols.push({ x: lerp(-d.rearOverhang, rearArch, 0.52) });
  arch(0);
  const a = ra * 1.12;
  for (const t of [0.2, 0.4, 0.6, 0.8]) cols.push({ x: lerp(a, wb - a, t) });
  arch(wb);
  cols.push({ x: lerp(wb + a, d.front, 0.45) });
  cols.push({ end: "nose" });
  return cols;
}

export function buildCage(design) {
  const d = design.zc ? design : compileDesign(design);
  const cols = buildColumns(d);
  const NX = cols.length - 1;
  const NC = CROSS.length - 1;
  const archTop = d.wheelRadius + d.archRadius;
  const verts = [];
  const index = new Map();
  const crease = new Map();
  const corner = new Set();

  const cornerX = (end, k) => {
    const line = d[end][k - 1];
    return end === "nose" ? line - d.setback.nose : line + d.setback.tail;
  };

  /** 侧面控制点（左侧，y > 0） */
  const side = (i, k) => {
    const c = cols[i];
    const name = ROWS[k - 1];
    if (c.end) {
      const x = cornerX(c.end, k);
      return [x, d.yc[name](x), d.zc[name](x)];
    }
    const w = [0, 0, 0.3, 0.65, 1][Math.min(4, k)] ?? 1;
    const x = c.ax === undefined ? c.x : lerp(c.ax, c.x, w);
    let z = d.zc[name](x);
    let y = d.yc[name](x);
    if (c.ax !== undefined && k < 4) {
      const zs = d.zc.sill(x);
      const lift = smoothstep(0, 0.75, (c.az - zs) / (archTop - zs));
      const shoulder = d.zc.shoulder(c.x);
      z = k === 1 ? c.az : lerp(z, lerp(c.az, shoulder, [0, 0, 0.3, 0.62][k]), lift);
      y += [0, 0.034, 0.012, 0][k] * lift;
    }
    return [x, y, z];
  };

  const bow = (x) => {
    // 前后风挡、引擎盖的平面弧度：中心线比边缘更靠前 / 靠后
    const nose = d.setback.nose * smoothstep(d.windshield.base, d.front, x);
    const glass = 0.13 * smoothstep(d.windshield.top - 0.5, d.windshield.base, x) * (1 - smoothstep(d.windshield.base, d.front - 0.1, x));
    const tail = -d.setback.tail * (1 - smoothstep(-d.rearOverhang, -d.rearOverhang + 0.7, x));
    return nose + glass + tail;
  };

  const point = (i, j, k) => {
    const f = CROSS[Math.abs(j)];
    const s = Math.sign(j);
    if (k === 0) {
      // 翻边：裙边与轮眉向内折入，形成真实的板件厚度
      const p = point(i, j, 1);
      const inset = 0.055;
      const c = cols[i];
      if (i === 0) p[0] += inset;
      else if (i === NX) p[0] -= inset;
      if (Math.abs(j) === NC) p[1] -= s * inset;
      if (c.ax === undefined) p[2] += 0.004;
      return p;
    }
    const e = side(i, k);
    if (Math.abs(j) === NC) return [e[0], s * e[1], e[2]];
    if (k === RAIL) {
      const isEnd = cols[i].end;
      const b = isEnd ? (isEnd === "nose" ? d.setback.nose : -d.setback.tail) : bow(e[0]);
      const x = e[0] + b * (1 - f * f);
      const zc = d.zc.center(x);
      return [x, s * f * e[1], zc - (zc - e[2]) * f ** 2.4];
    }
    const b = cols[i].end === "nose" ? d.setback.nose : -d.setback.tail;
    return [e[0] + b * (1 - f ** 2.2), s * f * e[1], e[2]];
  };

  const vid = (i, j, k) => {
    const key = `${i},${j},${k}`;
    let id = index.get(key);
    if (id === undefined) {
      id = verts.push(point(i, j, k)) - 1;
      index.set(key, id);
      if (cols[i].corner && Math.abs(j) === NC && k <= 1) corner.add(id);
    }
    return id;
  };

  const faces = [];
  const quad = (a, b, c, e, flip) => faces.push(flip ? [a, e, c, b] : [a, b, c, e]);
  for (let k = 0; k < RAIL; k += 1) {
    for (let i = 0; i < NX; i += 1) {
      quad(vid(i, -NC, k), vid(i + 1, -NC, k), vid(i + 1, -NC, k + 1), vid(i, -NC, k + 1), false);
      quad(vid(i, NC, k), vid(i + 1, NC, k), vid(i + 1, NC, k + 1), vid(i, NC, k + 1), true);
    }
    for (let j = -NC; j < NC; j += 1) {
      quad(vid(NX, j, k), vid(NX, j + 1, k), vid(NX, j + 1, k + 1), vid(NX, j, k + 1), false);
      quad(vid(0, j, k), vid(0, j + 1, k), vid(0, j + 1, k + 1), vid(0, j, k + 1), true);
    }
  }
  for (let i = 0; i < NX; i += 1) {
    for (let j = -NC; j < NC; j += 1) quad(vid(i, j, RAIL), vid(i + 1, j, RAIL), vid(i + 1, j + 1, RAIL), vid(i, j + 1, RAIL), false);
  }

  // 折痕：翻边为硬边；肩线与引擎盖棱线为半锐特征线
  const mark = (k, sharp, filter = () => true) => {
    for (const s of [-NC, NC]) {
      for (let i = 0; i < NX; i += 1) if (filter(i)) crease.set(edgeKey(vid(i, s, k), vid(i + 1, s, k)), sharp);
    }
  };
  mark(1, 10);
  for (let j = -NC; j < NC; j += 1) {
    crease.set(edgeKey(vid(0, j, 1), vid(0, j + 1, 1)), 10);
    crease.set(edgeKey(vid(NX, j, 1), vid(NX, j + 1, 1)), 10);
    // 尾翼棱线
    crease.set(edgeKey(vid(0, j, RAIL), vid(0, j + 1, RAIL)), 1.6);
  }
  mark(4, 1.5);
  mark(RAIL, 0.7);
  mark(5, 0.8);
  return { verts, faces, crease, corner, design: d };
}

/** 细分并把外廓精确归一到标称长宽（与碰撞模型一致），轴距段保持不变 */
export function buildBody(design, level = 3) {
  const cage = buildCage(design);
  const d = cage.design;
  const mesh = subdivide(cage, level);
  let x0 = Infinity;
  let x1 = -Infinity;
  let ym = 0;
  let zm = 0;
  for (const v of mesh.verts) {
    x0 = Math.min(x0, v[0]);
    x1 = Math.max(x1, v[0]);
    ym = Math.max(ym, v[1]);
    zm = Math.max(zm, v[2]);
  }
  const kr = d.rearOverhang / -x0;
  const kf = (d.front - d.wheelbase) / (x1 - d.wheelbase);
  const ky = d.width / 2 / ym;
  for (const v of mesh.verts) {
    if (v[0] < 0) v[0] *= kr;
    else if (v[0] > d.wheelbase) v[0] = d.wheelbase + (v[0] - d.wheelbase) * kf;
    v[1] *= ky;
  }
  return { design: d, quads: mesh, height: zm, ...toTriangles(mesh) };
}
