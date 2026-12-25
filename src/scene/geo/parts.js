/** 按材质归集几何体的“零件桶”，最终每种材质合并为一个网格，减少绘制调用。 */

import * as THREE from "three";
import { subdivide, toTriangles, edgeKey } from "./subdiv.js";
import { mirrorY } from "./project.js";

export class PartBin {
  constructor() {
    this.bins = new Map();
  }

  /** part: {position, normal, uv?} 或 THREE.BufferGeometry；matrix 可选 */
  add(material, part, matrix = null) {
    const g = part.isBufferGeometry ? normalize(part) : fromArrays(part);
    if (matrix) g.applyMatrix4(matrix);
    if (!this.bins.has(material)) this.bins.set(material, []);
    this.bins.get(material).push(g);
    return this;
  }

  /** 左右对称地各加一份 */
  addPair(material, part) {
    this.add(material, part);
    this.add(material, mirrorY(part));
    return this;
  }

  geometry(material) {
    const list = this.bins.get(material);
    return list?.length ? mergeAll(list) : null;
  }

  /** Map<材质名, BufferGeometry> */
  build() {
    const out = new Map();
    for (const key of this.bins.keys()) out.set(key, this.geometry(key));
    return out;
  }
}

function normalize(geometry) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(name)) g.deleteAttribute(name);
  if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
}

export function fromArrays({ position, normal, uv }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(position), 3));
  g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv ? new Float32Array(uv) : new Float32Array((position.length / 3) * 2), 2));
  return g;
}

export function mergeAll(list) {
  const total = list.reduce((s, g) => s + g.attributes.position.count, 0);
  const out = new THREE.BufferGeometry();
  for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2]]) {
    const a = new Float32Array(total * size);
    let o = 0;
    for (const g of list) {
      a.set(g.attributes[name].array, o);
      o += g.attributes[name].array.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(a, size));
  }
  return out;
}

export function matrix({ at = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1] } = {}) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...at),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
    new THREE.Vector3(...scale),
  );
}

/**
 * 软质方块：细分立方体，用于座椅、仪表台、后视镜等。
 * shape(x, y, z) 对 [-1,1]³ 上的控制点做任意变形；sharp 控制棱边软硬。
 */
export function softBox([sx, sy, sz], { sharp = 1, level = 3, shape = null, cuts = [2, 2, 2] } = {}) {
  const [nx, ny, nz] = cuts;
  const verts = [];
  const ids = new Map();
  const id = (i, j, k) => {
    const key = `${i},${j},${k}`;
    if (!ids.has(key)) {
      let p = [(2 * i) / nx - 1, (2 * j) / ny - 1, (2 * k) / nz - 1];
      if (shape) p = shape(...p);
      ids.set(key, verts.push([(p[0] * sx) / 2, (p[1] * sy) / 2, (p[2] * sz) / 2]) - 1);
    }
    return ids.get(key);
  };
  const faces = [];
  for (let i = 0; i < nx; i += 1) {
    for (let j = 0; j < ny; j += 1) {
      faces.push([id(i, j, nz), id(i + 1, j, nz), id(i + 1, j + 1, nz), id(i, j + 1, nz)]);
      faces.push([id(i, j, 0), id(i, j + 1, 0), id(i + 1, j + 1, 0), id(i + 1, j, 0)]);
    }
    for (let k = 0; k < nz; k += 1) {
      faces.push([id(i, 0, k), id(i + 1, 0, k), id(i + 1, 0, k + 1), id(i, 0, k + 1)]);
      faces.push([id(i, ny, k), id(i, ny, k + 1), id(i + 1, ny, k + 1), id(i + 1, ny, k)]);
    }
  }
  for (let j = 0; j < ny; j += 1) {
    for (let k = 0; k < nz; k += 1) {
      faces.push([id(nx, j, k), id(nx, j + 1, k), id(nx, j + 1, k + 1), id(nx, j, k + 1)]);
      faces.push([id(0, j, k), id(0, j, k + 1), id(0, j + 1, k + 1), id(0, j + 1, k)]);
    }
  }
  const crease = new Map();
  if (sharp > 0) {
    const edge = (a, b) => crease.set(edgeKey(a, b), sharp);
    for (const j of [0, ny]) for (const k of [0, nz]) for (let i = 0; i < nx; i += 1) edge(id(i, j, k), id(i + 1, j, k));
    for (const i of [0, nx]) for (const k of [0, nz]) for (let j = 0; j < ny; j += 1) edge(id(i, j, k), id(i, j + 1, k));
    for (const i of [0, nx]) for (const j of [0, ny]) for (let k = 0; k < nz; k += 1) edge(id(i, j, k), id(i, j, k + 1));
  }
  return fromArrays(toTriangles(subdivide({ verts, faces, crease }, level), 50));
}

/** 沿折线的圆管（线束、拉杆、弹簧） */
export function tube(points, radius, { closed = false, segments = null, sides = 8, tension = 0.5 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed, "catmullrom", tension);
  return new THREE.TubeGeometry(curve, segments ?? points.length * 6, radius, sides, closed);
}

/** 轴线沿 y 的圆柱（车轴方向） */
export const cylinderY = (r, len, n = 32, r2 = r) => new THREE.CylinderGeometry(r2, r, len, n);
export const cylinderX = (r, len, n = 32, r2 = r) => new THREE.CylinderGeometry(r2, r, len, n).rotateZ(-Math.PI / 2);
export const cylinderZ = (r, len, n = 32, r2 = r) => new THREE.CylinderGeometry(r2, r, len, n).rotateX(Math.PI / 2);
