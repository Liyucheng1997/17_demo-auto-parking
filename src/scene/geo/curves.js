/**
 * 一维型线与二维轮廓工具。纯数学，不依赖 three.js，可在 Node 中测试。
 */

export const clamp01 = (t) => Math.min(1, Math.max(0, t));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * 保形分段三次插值 (PCHIP)：过每个型值点且不产生过冲，
 * 与船体/车身放样中的“型线表”用法一致。knots: [[x, value], ...]
 */
export function profile(knots) {
  const n = knots.length;
  const xs = knots.map((k) => k[0]);
  const ys = knots.map((k) => k[1]);
  const h = [];
  const d = [];
  for (let i = 0; i < n - 1; i += 1) {
    h.push(xs[i + 1] - xs[i]);
    d.push((ys[i + 1] - ys[i]) / h[i]);
  }
  const m = new Array(n).fill(0);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    if (d[i - 1] * d[i] <= 0) continue;
    const w1 = 2 * h[i] + h[i - 1];
    const w2 = h[i] + 2 * h[i - 1];
    m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i += 1;
    const t = (x - xs[i]) / h[i];
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * ys[i] +
      (t3 - 2 * t2 + t) * h[i] * m[i] +
      (-2 * t3 + 3 * t2) * ys[i + 1] +
      (t3 - t2) * h[i] * m[i + 1]
    );
  };
}

/** 折线倒圆角。points: [[u, v, r?], ...]，闭合轮廓；r 为该角的圆角半径 */
export function roundedPolygon(points, defaultRadius = 0, arcSteps = 6) {
  const out = [];
  const n = points.length;
  for (let i = 0; i < n; i += 1) {
    const p = points[i];
    const a = points[(i + n - 1) % n];
    const b = points[(i + 1) % n];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]);
    const lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const cut = Math.min(p[2] ?? defaultRadius, la * 0.48, lb * 0.48);
    if (cut < 1e-5) {
      out.push([p[0], p[1]]);
      continue;
    }
    const s = [p[0] + ((a[0] - p[0]) / la) * cut, p[1] + ((a[1] - p[1]) / la) * cut];
    const e = [p[0] + ((b[0] - p[0]) / lb) * cut, p[1] + ((b[1] - p[1]) / lb) * cut];
    for (let k = 0; k <= arcSteps; k += 1) {
      const t = k / arcSteps;
      const q = (1 - t) * (1 - t);
      const r = 2 * t * (1 - t);
      const w = t * t;
      out.push([q * s[0] + r * p[0] + w * e[0], q * s[1] + r * p[1] + w * e[1]]);
    }
  }
  return out;
}

export function roundedRect(cx, cy, w, h, r, arcSteps = 5) {
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const y0 = cy - h / 2;
  const y1 = cy + h / 2;
  return roundedPolygon([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], r, arcSteps);
}

export function circle(cx, cy, r, n = 20) {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
}

/** 折线按弧长加密，使投影到曲面后不会悬空或穿入 */
export function densify(points, step, closed = false) {
  const out = [];
  const n = points.length;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let j = 0; j < k; j += 1) out.push([lerp(a[0], b[0], j / k), lerp(a[1], b[1], j / k)]);
  }
  if (!closed) out.push([...points[n - 1]]);
  return out;
}
