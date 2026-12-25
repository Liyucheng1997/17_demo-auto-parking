/** 绿化带：实例化叶片堆出的绿篱、观赏草与小乔木。 */

import * as THREE from "three";
import { createRng } from "../../core/math.js";
import { mergeAll, tube } from "../geo/parts.js";

/** 单片折叶：两个三角形，沿中脉轻微对折 */
function leafGeometry() {
  const g = new THREE.BufferGeometry();
  const p = [0, 0, 0, 0.5, 0.26, 0.1, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0.5, -0.26, 0.1];
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute([0, -0.35, 0.94, 0, -0.35, 0.94, 0, -0.35, 0.94, 0, 0.35, 0.94, 0, 0.35, 0.94, 0, 0.35, 0.94], 3));
  return g;
}

export function buildPlanting(island, seed = 11) {
  const rng = createRng(seed);
  const group = new THREE.Group();
  const leaves = [];
  const base = new THREE.Color();
  const put = (x, y, z, size, normal, color) => leaves.push({ x, y, z, size, normal, color });
  const yc = (island.y0 + island.y1) / 2;
  const trees = [12.6, 20.6, 29.4, 37.4];

  // 绿篱：圆角长方体外壳上布叶
  const hedge = (x0, x1, y0, y1, h) => {
    const area = 2 * (x1 - x0) * h + (x1 - x0) * (y1 - y0);
    const count = Math.round(area * 330);
    for (let i = 0; i < count; i += 1) {
      const x = x0 + rng() * (x1 - x0);
      const t = rng() * (2 * h + (y1 - y0));
      let y;
      let z;
      let n;
      if (t < h) [y, z, n] = [y0, t, [0, -1, 0.35]];
      else if (t < h + (y1 - y0)) [y, z, n] = [y0 + t - h, h, [0, 0, 1]];
      else [y, z, n] = [y1, 2 * h + (y1 - y0) - t, [0, 1, 0.35]];
      const j = 0.045;
      const wave = 0.03 * Math.sin(x * 3.1) + 0.02 * Math.sin(x * 7.7);
      base.setHSL(0.27 + rng() * 0.05, 0.3 + rng() * 0.12, 0.17 + rng() * 0.13 + (z / h) * 0.06);
      put(x + (rng() - 0.5) * j, y + (rng() - 0.5) * j, 0.17 + z + (z > h * 0.8 ? wave : 0) + (rng() - 0.5) * j, 0.075 + rng() * 0.05, n, base.getHex());
    }
  };
  const gaps = [island.x0 + 0.3, ...trees.flatMap((t) => [t - 1.1, t + 1.1]), island.x1 - 0.3];
  for (let i = 0; i < gaps.length; i += 2) hedge(gaps[i], gaps[i + 1], yc - 0.42, yc + 0.42, 0.5 + 0.06 * (i % 4 === 0 ? 1 : 0));

  // 树池中的观赏草
  const grass = [];
  for (const tx of trees) {
    for (let k = 0; k < 11; k += 1) {
      const gx = tx + (rng() - 0.5) * 1.9;
      const gy = yc + (rng() - 0.5) * 1.3;
      if (Math.hypot(gx - tx, gy - yc) < 0.22) continue;
      for (let b = 0; b < 46; b += 1) {
        const a = rng() * Math.PI * 2;
        const lean = 0.15 + rng() * 0.5;
        base.setHSL(0.19 + rng() * 0.05, 0.24 + rng() * 0.12, 0.36 + rng() * 0.18);
        grass.push({ x: gx, y: gy, a, lean, len: 0.28 + rng() * 0.24, color: base.getHex() });
      }
    }
  }

  // 小乔木：分枝骨架 + 分簇树冠
  const wood = [];
  for (const tx of trees) {
    const height = 2.5 + rng() * 0.35;
    const lean = (rng() - 0.5) * 0.12;
    wood.push(tube([[tx, yc, 0.1], [tx + lean * 0.4, yc, 0.8], [tx + lean, yc + 0.03, height * 0.72]], 0.042, { segments: 14, sides: 9 }));
    const clusters = [];
    const arms = 9;
    for (let i = 0; i < arms; i += 1) {
      const a = (i / arms) * Math.PI * 2 + rng() * 0.6;
      const r = 0.32 + rng() * 0.38;
      const z = height * (0.66 + rng() * 0.36);
      const from = height * (0.4 + rng() * 0.28);
      const tip = [tx + lean + r * Math.cos(a), yc + r * Math.sin(a) * 0.9, z];
      wood.push(tube([[tx + lean * 0.7, yc, from], [tx + lean + r * 0.4 * Math.cos(a), yc + r * 0.4 * Math.sin(a), (from + z) / 2], tip], 0.0145, { segments: 8, sides: 5 }));
      clusters.push([...tip, 0.27 + rng() * 0.12]);
    }
    clusters.push([tx + lean, yc, height + 0.02, 0.36]);
    for (const [cx, cy, cz, r] of clusters) {
      for (let i = 0; i < 340; i += 1) {
        const u = rng() * 2 - 1;
        const a = rng() * Math.PI * 2;
        const s = Math.sqrt(1 - u * u);
        const n = [s * Math.cos(a), s * Math.sin(a), u];
        const d = r * (0.55 + 0.45 * Math.cbrt(rng()));
        base.setHSL(0.245 + rng() * 0.05, 0.3 + rng() * 0.14, 0.2 + rng() * 0.13 + (u + 1) * 0.045);
        put(cx + n[0] * d, cy + n[1] * d, cz + n[2] * d * 0.78, 0.075 + rng() * 0.045, [n[0], n[1], n[2] + 0.5], base.getHex());
      }
    }
  }

  const leafMat = new THREE.MeshStandardMaterial({ roughness: 0.72, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(leafGeometry(), leafMat, leaves.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const twist = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);
  const n = new THREE.Vector3();
  const c = new THREE.Color();
  leaves.forEach((l, i) => {
    n.set(l.normal[0] + (rng() - 0.5) * 1.1, l.normal[1] + (rng() - 0.5) * 1.1, l.normal[2] + (rng() - 0.5) * 1.1).normalize();
    q.setFromUnitVectors(zAxis, n).multiply(twist.setFromAxisAngle(zAxis, rng() * Math.PI * 2));
    m.compose(new THREE.Vector3(l.x, l.y, l.z), q, new THREE.Vector3(l.size, l.size, l.size));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.setHex(l.color));
  });
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  group.add(mesh);

  // 草叶：细长三角形
  const blade = new THREE.BufferGeometry();
  blade.setAttribute("position", new THREE.Float32BufferAttribute([-0.012, 0, 0, 0.012, 0, 0, 0.009, 0.1, 0.62, -0.012, 0, 0, 0.009, 0.1, 0.62, -0.009, 0.1, 0.62, -0.009, 0.1, 0.62, 0.009, 0.1, 0.62, 0, 0.3, 1], 3));
  blade.computeVertexNormals();
  const bm = new THREE.InstancedMesh(blade, leafMat, grass.length);
  grass.forEach((g, i) => {
    q.setFromAxisAngle(zAxis, g.a);
    m.compose(new THREE.Vector3(g.x, g.y, 0.14), q, new THREE.Vector3(1, g.lean * 1.4 * g.len, g.len));
    bm.setMatrixAt(i, m);
    bm.setColorAt(i, c.setHex(g.color));
  });
  bm.receiveShadow = true;
  bm.frustumCulled = false;
  group.add(bm);

  const trunk = new THREE.Mesh(mergeAll(wood.map((g) => g.toNonIndexed())), new THREE.MeshStandardMaterial({ color: 0x6d6258, roughness: 0.9 }));
  trunk.castShadow = trunk.receiveShadow = true;
  group.add(trunk);
  return group;
}
