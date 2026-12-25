/**
 * 曲面投影建模：把二维轮廓（车窗、灯具、门缝……）沿某个方向投影到车身曲面上，
 * 得到贴合曲面、法线连续的独立零件；也能反过来按轮廓在车身上精确开孔。
 */

import { ShapeUtils, Vector2 } from "three";
import { densify } from "./curves.js";

const CELL = 0.06;
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => {
  const l = Math.hypot(...a) || 1;
  return a.map((v) => v / l);
};

/** 常用视图：u、v 为图纸平面坐标轴，d 为由外向内的投影方向 */
export const VIEWS = {
  left: { u: [1, 0, 0], v: [0, 0, 1], d: [0, -1, 0] },
  top: { u: [1, 0, 0], v: [0, 1, 0], d: [0, 0, -1] },
  front: { u: [0, 1, 0], v: [0, 0, 1], d: [-1, 0, 0] },
  rear: { u: [0, 1, 0], v: [0, 0, 1], d: [1, 0, 0] },
};

/** 斜向视图：用于包角的灯组。angle 为投影方向与车头方向的夹角 */
export function cornerView(origin, angle, end = 1) {
  const d = [-end * Math.cos(angle), -Math.sin(angle), 0];
  return { u: [-end * Math.sin(angle), Math.cos(angle), 0], v: [0, 0, 1], d, origin };
}

export class SurfaceProjector {
  constructor({ position, normal }) {
    this.position = position;
    this.normal = normal;
    this.grids = new Map();
  }

  #grid(view) {
    let g = this.grids.get(view);
    if (g) return g;
    const { u, v, d, origin = [0, 0, 0] } = view;
    const P = this.position;
    const N = this.normal;
    const cells = new Map();
    const n = P.length / 9;
    const uv = new Float32Array(n * 9); // 每个三角形：(u,v,深度)×3
    for (let t = 0; t < n; t += 1) {
      let facing = 0;
      let u0 = Infinity;
      let u1 = -Infinity;
      let v0 = Infinity;
      let v1 = -Infinity;
      for (let k = 0; k < 3; k += 1) {
        const o = t * 9 + k * 3;
        const p = [P[o] - origin[0], P[o + 1] - origin[1], P[o + 2] - origin[2]];
        const pu = dot(p, u);
        const pv = dot(p, v);
        uv[o] = pu;
        uv[o + 1] = pv;
        uv[o + 2] = dot(p, d);
        facing += N[o] * d[0] + N[o + 1] * d[1] + N[o + 2] * d[2];
        u0 = Math.min(u0, pu);
        u1 = Math.max(u1, pu);
        v0 = Math.min(v0, pv);
        v1 = Math.max(v1, pv);
      }
      if (facing > -0.03) continue;
      for (let a = Math.floor(u0 / CELL); a <= Math.floor(u1 / CELL); a += 1) {
        for (let b = Math.floor(v0 / CELL); b <= Math.floor(v1 / CELL); b += 1) {
          const key = a * 4096 + b;
          const list = cells.get(key);
          if (list) list.push(t);
          else cells.set(key, [t]);
        }
      }
    }
    g = { cells, uv };
    this.grids.set(view, g);
    return g;
  }

  /** 图纸坐标 (pu, pv) → 曲面上的点与法线；落空返回 null */
  sample(view, pu, pv) {
    const { cells, uv } = this.#grid(view);
    const list = cells.get(Math.floor(pu / CELL) * 4096 + Math.floor(pv / CELL));
    if (!list) return null;
    let best = null;
    let depth = Infinity;
    for (const t of list) {
      const o = t * 9;
      const ax = uv[o], ay = uv[o + 1], bx = uv[o + 3], by = uv[o + 4], cx = uv[o + 6], cy = uv[o + 7];
      const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(den) < 1e-14) continue;
      const wa = ((by - cy) * (pu - cx) + (cx - bx) * (pv - cy)) / den;
      const wb = ((cy - ay) * (pu - cx) + (ax - cx) * (pv - cy)) / den;
      const wc = 1 - wa - wb;
      if (wa < -1e-4 || wb < -1e-4 || wc < -1e-4) continue;
      const z = wa * uv[o + 2] + wb * uv[o + 5] + wc * uv[o + 8];
      if (z < depth) {
        depth = z;
        best = [o, wa, wb, wc];
      }
    }
    if (!best) return null;
    const [o, wa, wb, wc] = best;
    const P = this.position;
    const N = this.normal;
    const mixAt = (A, k) => wa * A[o + k] + wb * A[o + 3 + k] + wc * A[o + 6 + k];
    return { p: [mixAt(P, 0), mixAt(P, 1), mixAt(P, 2)], n: unit([mixAt(N, 0), mixAt(N, 1), mixAt(N, 2)]) };
  }

  /** 找不到交点时沿轮廓内侧逐步收缩，保证灯具轮廓略微越界也不破面 */
  #sampleSafe(view, pu, pv, cu, cv) {
    for (let s = 0; s <= 1; s += 0.04) {
      const hit = this.sample(view, pu + (cu - pu) * s, pv + (cv - pv) * s);
      if (hit) return hit;
    }
    return { p: [0, 0, 0], n: [0, 0, 1] };
  }

  /** 闭合轮廓 → 贴合曲面的面片。offset 为沿法线抬升高度 */
  patch(outline, view, { offset = 0.002, maxEdge = 0.045, hole = null, dome = 0 } = {}) {
    const contour = densify(outline, maxEdge, true).map(([a, b]) => new Vector2(a, b));
    const holes = hole ? [densify(hole, maxEdge, true).map(([a, b]) => new Vector2(a, b))] : [];
    if (ShapeUtils.isClockWise(contour)) contour.reverse();
    for (const h of holes) if (!ShapeUtils.isClockWise(h)) h.reverse();
    let tris = ShapeUtils.triangulateShape(contour, holes);
    const pts = [contour, ...holes].flat().map((p) => [p.x, p.y]);
    const rim = pts.length;
    tris = refine(pts, tris, maxEdge);
    let cu = 0;
    let cv = 0;
    for (const p of contour) {
      cu += p.x / contour.length;
      cv += p.y / contour.length;
    }
    const samples = pts.map(([a, b], i) => {
      const s = this.#sampleSafe(view, a, b, cu, cv);
      const h = offset + (i >= rim ? dome : 0);
      return { p: s.p.map((x, k) => x + s.n[k] * h), n: s.n };
    });
    const position = [];
    const normal = [];
    const uv = [];
    const flip = dot(cross(view.u, view.v), view.d) > 0;
    for (const [a, b, c] of tris) {
      for (const i of flip ? [a, c, b] : [a, b, c]) {
        position.push(...samples[i].p);
        normal.push(...samples[i].n);
        uv.push(...pts[i]);
      }
    }
    return { position, normal, uv };
  }

  /** 折线 → 贴合曲面的窄带（门缝、饰条、灯带） */
  strip(line, view, { width = 0.007, offset = 0.0015, closed = false, step = 0.03 } = {}) {
    const pts = densify(line, step, closed);
    const hits = pts.map(([a, b]) => this.sample(view, a, b));
    const position = [];
    const normal = [];
    const uv = [];
    const n = hits.length;
    const rails = hits.map((h, i) => {
      if (!h) return null;
      const prev = hits[closed ? (i + n - 1) % n : Math.max(0, i - 1)] || h;
      const next = hits[closed ? (i + 1) % n : Math.min(n - 1, i + 1)] || h;
      const dir = unit([next.p[0] - prev.p[0], next.p[1] - prev.p[1], next.p[2] - prev.p[2]]);
      const side = unit(cross(h.n, dir));
      const at = (s) => h.p.map((x, k) => x + h.n[k] * offset + side[k] * s * (width / 2));
      return { a: at(1), b: at(-1), n: h.n };
    });
    const count = closed ? n : n - 1;
    for (let i = 0; i < count; i += 1) {
      const r = rails[i];
      const q = rails[(i + 1) % n];
      if (!r || !q || Math.hypot(r.a[0] - q.a[0], r.a[1] - q.a[1], r.a[2] - q.a[2]) > step * 5) continue;
      position.push(...r.a, ...r.b, ...q.b, ...r.a, ...q.b, ...q.a);
      normal.push(...r.n, ...r.n, ...q.n, ...r.n, ...q.n, ...q.n);
      const u0 = i / count;
      const u1 = (i + 1) / count;
      uv.push(u0, 0, u0, 1, u1, 1, u0, 0, u1, 1, u1, 0);
    }
    return { position, normal, uv };
  }

  /** 按轮廓在曲面上开孔（任意简单多边形）；只切除朝向 view 的那一侧 */
  cut(outline, view) {
    const { u, v, d, origin = [0, 0, 0] } = view;
    const contour = outline.map(([a, b]) => new Vector2(a, b));
    // 分解为凸片逐一相减；每片记录包围盒与三条向内的半平面
    const cells = ShapeUtils.triangulateShape(contour, []).map((tri) => {
      let q = tri.map((i) => outline[i]);
      const area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]);
      if (Math.abs(area) < 1e-9) return null;
      if (area < 0) q = [q[0], q[2], q[1]];
      return {
        box: [Math.min(q[0][0], q[1][0], q[2][0]), Math.max(q[0][0], q[1][0], q[2][0]), Math.min(q[0][1], q[1][1], q[2][1]), Math.max(q[0][1], q[1][1], q[2][1])],
        lines: q.map((a, i) => {
          const b = q[(i + 1) % 3];
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l, a[0], a[1]];
        }),
      };
    }).filter(Boolean);
    const P = this.position;
    const N = this.normal;
    const outP = [];
    const outN = [];
    const emit = (ring) => {
      for (let i = 1; i < ring.length - 1; i += 1) {
        for (const q of [ring[0], ring[i], ring[i + 1]]) {
          outP.push(...q.p);
          outN.push(...q.n);
        }
      }
    };
    const apart = (ring, box) =>
      ring.every((q) => q.u <= box[0]) || ring.every((q) => q.u >= box[1]) || ring.every((q) => q.v <= box[2]) || ring.every((q) => q.v >= box[3]);
    for (let o = 0; o < P.length; o += 9) {
      const tri = [];
      let facing = 0;
      for (let k = 0; k < 9; k += 3) {
        const p = [P[o + k], P[o + k + 1], P[o + k + 2]];
        const n = [N[o + k], N[o + k + 1], N[o + k + 2]];
        const r = [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]];
        facing += dot(n, d);
        tri.push({ p, n, u: dot(r, u), v: dot(r, v) });
      }
      let pieces = [tri];
      if (facing <= -0.03) {
        for (const cell of cells) {
          if (!pieces.length) break;
          const next = [];
          for (const ring of pieces) {
            if (apart(ring, cell.box)) next.push(ring);
            else subtract(ring, cell.lines, next);
          }
          pieces = next;
        }
      }
      pieces.forEach(emit);
    }
    this.position = new Float32Array(outP);
    this.normal = new Float32Array(outN);
    this.grids.clear();
  }
}

/** 凸多边形 ring 减去由半平面围成的凸片，剩余部分写入 out */
function subtract(ring, lines, out) {
  const outer = [];
  let rest = ring;
  for (const [nx, ny, px, py] of lines) {
    const dist = rest.map((q) => (q.u - px) * nx + (q.v - py) * ny);
    if (dist.every((s) => s >= -1e-9)) continue;
    if (dist.every((s) => s <= 1e-9)) {
      out.push(ring);
      return;
    }
    const inside = [];
    const cut = [];
    for (let i = 0; i < rest.length; i += 1) {
      const j = (i + 1) % rest.length;
      (dist[i] >= 0 ? inside : cut).push(rest[i]);
      if (dist[i] >= 0 !== dist[j] >= 0) {
        const t = dist[i] / (dist[i] - dist[j]);
        const m = (a, b) => a.map((x, k) => x + (b[k] - x) * t);
        const q = {
          p: m(rest[i].p, rest[j].p),
          n: unit(m(rest[i].n, rest[j].n)),
          u: rest[i].u + (rest[j].u - rest[i].u) * t,
          v: rest[i].v + (rest[j].v - rest[i].v) * t,
        };
        inside.push(q);
        cut.push(q);
      }
    }
    if (cut.length > 2) outer.push(cut);
    rest = inside;
    if (rest.length < 3) break;
  }
  out.push(...outer);
}

/** 按最长边一致细分：每条超长边取中点，两侧三角形使用同一中点，不产生裂缝 */
function refine(pts, tris, maxEdge) {
  let list = tris;
  for (let pass = 0; pass < 12; pass += 1) {
    const mids = new Map();
    const mid = (a, b) => {
      const l = Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]);
      if (l <= maxEdge) return -1;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      let m = mids.get(key);
      if (m === undefined) {
        m = pts.push([(pts[a][0] + pts[b][0]) / 2, (pts[a][1] + pts[b][1]) / 2]) - 1;
        mids.set(key, m);
      }
      return m;
    };
    const next = [];
    for (const [a, b, c] of list) {
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      const code = (ab >= 0 ? 1 : 0) | (bc >= 0 ? 2 : 0) | (ca >= 0 ? 4 : 0);
      if (code === 0) next.push([a, b, c]);
      else if (code === 1) next.push([a, ab, c], [ab, b, c]);
      else if (code === 2) next.push([a, b, bc], [a, bc, c]);
      else if (code === 4) next.push([a, b, ca], [ca, b, c]);
      else if (code === 3) next.push([ab, b, bc], [a, ab, bc], [a, bc, c]);
      else if (code === 6) next.push([bc, c, ca], [a, b, bc], [a, bc, ca]);
      else if (code === 5) next.push([a, ab, ca], [ab, b, c], [ab, c, ca]);
      else next.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
    }
    list = next;
    if (!mids.size) break;
  }
  return list;
}

/** 关于车辆纵向对称面镜像 */
export function mirrorY(part) {
  const position = [];
  const normal = [];
  const uv = part.uv ? [] : null;
  for (let t = 0; t < part.position.length / 9; t += 1) {
    for (const k of [0, 2, 1]) {
      const o = t * 9 + k * 3;
      position.push(part.position[o], -part.position[o + 1], part.position[o + 2]);
      normal.push(part.normal[o], -part.normal[o + 1], part.normal[o + 2]);
      if (uv) uv.push(part.uv[t * 6 + k * 2], part.uv[t * 6 + k * 2 + 1]);
    }
  }
  return { position, normal, uv };
}
