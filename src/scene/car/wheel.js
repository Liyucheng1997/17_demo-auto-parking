/** 车轮：轮胎截面旋成、轮辋、辐条、制动盘与卡钳。局部坐标轴线为 y，+y 为外侧。 */

import * as THREE from "three";
import { cylinderY, matrix, PartBin, softBox } from "../geo/parts.js";

export function buildWheel({ wheelRadius: R, wheelWidth: W, spokes }, { hero = false } = {}) {
  const seg = hero ? 72 : 36;
  const h = W / 2;
  const rr = R - (hero ? 0.082 : 0.092);
  const spin = new PartBin();
  const fixed = new PartBin();
  const lathe = (pts, n = seg) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n);

  // 轮胎：胎侧微鼓，胎面四条纵向花纹沟
  const tread = [];
  const grooves = hero ? [-0.55, -0.19, 0.19, 0.55] : [];
  const tw = h - 0.03;
  for (const g of grooves) tread.push([R - 0.001, tw * g - 0.007], [R - 0.009, tw * g - 0.005], [R - 0.009, tw * g + 0.005], [R - 0.001, tw * g + 0.007]);
  spin.add("rubber", lathe([
    [rr - 0.006, -h + 0.02], [rr + 0.012, -h + 0.004], [(rr + R) / 2, -h - 0.004], [R - 0.024, -h + 0.008], [R - 0.007, -h + 0.022], [R - 0.001, -tw],
    ...tread,
    [R - 0.001, tw], [R - 0.007, h - 0.022], [R - 0.024, h - 0.008], [(rr + R) / 2, h + 0.004], [rr + 0.012, h - 0.004], [rr - 0.006, h - 0.02],
  ]));
  // 轮辋
  spin.add("rim", lathe([[rr - 0.006, h - 0.02], [rr + 0.006, h - 0.005], [rr - 0.004, h - 0.003], [rr - 0.014, h - 0.012], [rr - 0.018, h - 0.03]].reverse()));
  spin.add("rimDark", lathe([[rr - 0.018, h - 0.03], [rr - 0.026, h - 0.075], [rr - 0.03, -h + 0.03]].reverse()));
  spin.add("rimDark", cylinderY(rr - 0.028, 0.006, seg), matrix({ at: [0, -h + 0.035, 0] }));

  // 辐条：平面轮廓拉伸 + 倒角，再按半径做碟形
  const arm = (t0, w0, t1, w1) => {
    const r0 = 0.038;
    const r1 = rr - 0.012;
    const s = new THREE.Shape();
    s.moveTo(r0, t0 - w0 / 2);
    s.quadraticCurveTo((r0 + r1) / 2, (t0 + t1) / 2 - Math.min(w0, w1) * 0.46, r1, t1 - w1 / 2);
    s.lineTo(r1, t1 + w1 / 2);
    s.quadraticCurveTo((r0 + r1) / 2, (t0 + t1) / 2 + Math.min(w0, w1) * 0.46, r0, t0 + w0 / 2);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: hero ? 3 : 1, curveSegments: hero ? 10 : 5 });
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i += 1) {
      const r = Math.hypot(p.getX(i), p.getZ(i));
      const k = Math.min(1, Math.max(0, (r - r0) / (r1 - r0)));
      p.setY(i, p.getY(i) + h - 0.062 + 0.026 * k * k);
    }
    g.computeVertexNormals();
    return g;
  };
  const face = "rim";
  for (let i = 0; i < spokes; i += 1) {
    const m = matrix({ rot: [0, (i / spokes) * Math.PI * 2, 0] });
    if (spokes <= 5) {
      const spread = 0.3 * rr;
      spin.add(face, arm(0.017, 0.03, spread, 0.04), m);
      spin.add(face, arm(-0.017, 0.03, -spread, 0.04), m);
      if (hero) spin.add("rimDark", arm(0, 0.03, 0, 0.1), m.clone().multiply(matrix({ at: [0, -0.014, 0] })));
    } else {
      spin.add(face, arm(0, 0.03, 0, spokes > 8 ? 0.024 : 0.044), m);
    }
  }
  spin.add(face, lathe([[0.0005, h - 0.026], [0.032, h - 0.028], [0.05, h - 0.036], [0.056, h - 0.07]].reverse(), 36));
  spin.add("gloss", cylinderY(0.026, 0.004, 28), matrix({ at: [0, h - 0.025, 0] }));
  if (hero) {
    for (let i = 0; i < 5; i += 1) {
      const a = ((i + 0.5) / 5) * Math.PI * 2;
      spin.add("rimDark", cylinderY(0.0065, 0.014, 6), matrix({ at: [0.043 * Math.cos(a), h - 0.034, 0.043 * Math.sin(a)] }));
    }
    // 打孔通风盘
    const disc = new THREE.Shape().absarc(0, 0, 0.168, 0, Math.PI * 2);
    disc.holes.push(new THREE.Path().absarc(0, 0, 0.07, 0, Math.PI * 2, true));
    for (let ring = 0; ring < 3; ring += 1) {
      for (let i = 0; i < 20; i += 1) {
        const a = ((i + ring / 3) / 20) * Math.PI * 2;
        const r = 0.098 + ring * 0.024;
        disc.holes.push(new THREE.Path().absarc(r * Math.cos(a), r * Math.sin(a), 0.0042, 0, Math.PI * 2, true));
      }
    }
    spin.add("disc", new THREE.ExtrudeGeometry(disc, { depth: 0.022, bevelEnabled: false, curveSegments: 24 }).rotateX(-Math.PI / 2), matrix({ at: [0, h - 0.13, 0] }));
    spin.add("rimDark", cylinderY(0.075, 0.05, 28), matrix({ at: [0, h - 0.11, 0] }));
    fixed.add("caliper", softBox([0.09, 0.07, 0.2], { sharp: 0.9, cuts: [2, 2, 4], shape: (x, y, z) => [x + 0.55 * (1 - z * z) - 0.3, y, z] }), matrix({ at: [-0.135, h - 0.115, 0] }));
  } else {
    spin.add("disc", cylinderY(0.15, 0.014, 24), matrix({ at: [0, h - 0.11, 0] }));
  }
  return { spin: spin.build(), fixed: fixed.build() };
}
