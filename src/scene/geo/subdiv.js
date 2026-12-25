/**
 * Catmull–Clark 细分曲面，支持半锐折痕 (semi-sharp crease) 与边界/角点规则。
 * 纯数学，不依赖 three.js。
 *
 * mesh = {
 *   verts:  [[x, y, z], ...],
 *   faces:  [[a, b, c, d], ...],            // 四边形，逆时针为外侧
 *   crease: Map<"a|b", sharpness>,
 *   corner: Set<vertexIndex>,               // 细分时保持不动的尖点
 * }
 */

export const edgeKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function subdivide(mesh, levels) {
  let m = mesh;
  for (let i = 0; i < levels; i += 1) m = subdivideOnce(m);
  return m;
}

function subdivideOnce({ verts, faces, crease = new Map(), corner = new Set() }) {
  const nv = verts.length;
  const facePoints = faces.map((f) => average(f.map((i) => verts[i])));
  const edges = new Map();
  const vertFaces = Array.from({ length: nv }, () => []);
  faces.forEach((f, fi) => {
    for (let k = 0; k < f.length; k += 1) {
      const a = f[k];
      const b = f[(k + 1) % f.length];
      vertFaces[a].push(fi);
      const key = edgeKey(a, b);
      let e = edges.get(key);
      if (!e) edges.set(key, (e = { a, b, faces: [], index: 0, sharp: crease.get(key) || 0 }));
      e.faces.push(fi);
    }
  });

  const out = new Array(nv);
  const vertEdges = Array.from({ length: nv }, () => []);
  const nextCrease = new Map();

  // 面点
  const faceIndex = facePoints.map((p) => out.push(p) - 1);
  // 边点
  for (const e of edges.values()) {
    vertEdges[e.a].push(e);
    vertEdges[e.b].push(e);
    const mid = average([verts[e.a], verts[e.b]]);
    if (e.faces.length < 2) e.sharp = Infinity;
    let p = mid;
    if (e.sharp < 1) {
      const smooth = average([verts[e.a], verts[e.b], facePoints[e.faces[0]], facePoints[e.faces[1]]]);
      p = mix(smooth, mid, e.sharp);
    }
    e.index = out.push(p) - 1;
    if (e.sharp > 1) {
      nextCrease.set(edgeKey(e.a, e.index), e.sharp - 1);
      nextCrease.set(edgeKey(e.b, e.index), e.sharp - 1);
    }
  }
  // 顶点
  for (let v = 0; v < nv; v += 1) {
    const p = verts[v];
    const es = vertEdges[v];
    if (!es.length || corner.has(v)) {
      out[v] = [...p];
      continue;
    }
    const sharp = es.filter((e) => e.sharp > 0);
    const n = es.length;
    const Q = average(vertFaces[v].map((f) => facePoints[f]));
    const R = average(es.map((e) => average([verts[e.a], verts[e.b]])));
    const smooth = [0, 1, 2].map((k) => (Q[k] + 2 * R[k] + (n - 3) * p[k]) / n);
    if (sharp.length < 2) {
      out[v] = smooth;
      continue;
    }
    let hard;
    if (sharp.length === 2) {
      const [o0, o1] = sharp.map((e) => verts[e.a === v ? e.b : e.a]);
      hard = [0, 1, 2].map((k) => (6 * p[k] + o0[k] + o1[k]) / 8);
    } else {
      hard = [...p];
    }
    const s = Math.min(1, sharp.reduce((sum, e) => sum + Math.min(1, e.sharp), 0) / sharp.length);
    out[v] = mix(smooth, hard, s);
  }

  const nextFaces = [];
  faces.forEach((f, fi) => {
    const n = f.length;
    for (let k = 0; k < n; k += 1) {
      const prev = edges.get(edgeKey(f[(k + n - 1) % n], f[k])).index;
      const next = edges.get(edgeKey(f[k], f[(k + 1) % n])).index;
      nextFaces.push([f[k], next, faceIndex[fi], prev]);
    }
  });
  return { verts: out, faces: nextFaces, crease: nextCrease, corner };
}

/**
 * 输出三角形面片（非索引）。法线按夹角阈值平滑：小于阈值的相邻面共享法线，
 * 折边处自动断开，避免轮眉、裙边出现错误的渐变阴影。
 */
export function toTriangles({ verts, faces }, creaseAngle = 38) {
  const cosLimit = Math.cos((creaseAngle * Math.PI) / 180);
  const normals = faces.map((f) => quadNormal(f.map((i) => verts[i])));
  const around = Array.from({ length: verts.length }, () => []);
  faces.forEach((f, fi) => f.forEach((v) => around[v].push(fi)));
  const position = new Float32Array(faces.length * 18);
  const normal = new Float32Array(faces.length * 18);
  let o = 0;
  const corner = (fi, v) => {
    const fn = normals[fi];
    const sum = [0, 0, 0];
    for (const g of around[v]) {
      const gn = normals[g];
      if (dot(unit(fn), unit(gn)) < cosLimit) continue;
      sum[0] += gn[0];
      sum[1] += gn[1];
      sum[2] += gn[2];
    }
    return unit(sum);
  };
  faces.forEach((f, fi) => {
    const ns = f.map((v) => corner(fi, v));
    for (const k of [0, 1, 2, 0, 2, 3]) {
      position.set(verts[f[k]], o);
      normal.set(ns[k], o);
      o += 3;
    }
  });
  return { position, normal };
}

function average(points) {
  const s = [0, 0, 0];
  for (const p of points) {
    s[0] += p[0];
    s[1] += p[1];
    s[2] += p[2];
  }
  return s.map((v) => v / points.length);
}

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function unit(a) {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

/** 面积加权法线（对角线叉积） */
function quadNormal([a, b, c, d]) {
  const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const v = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
}
