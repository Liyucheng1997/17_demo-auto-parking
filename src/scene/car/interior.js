/** 座舱与底盘：玻璃内可见的座椅与仪表台；透视模式下可见的三电、悬架与转向机构。 */

import * as THREE from "three";
import { lerp } from "../geo/curves.js";
import { cylinderX, cylinderY, cylinderZ, matrix, PartBin, softBox, tube } from "../geo/parts.js";
import { ultrasonicLayout } from "../../model/vehicle.js";

export function buildInterior(d) {
  const bin = new PartBin();
  const wb = d.wheelbase;
  const floor = 0.33;
  bin.add("carpet", new THREE.BoxGeometry(2.55, 1.42, 0.03), matrix({ at: [1.0, 0, floor] }));
  bin.add("carpet", softBox([0.12, 1.4, 0.5], { sharp: 1.5, level: 2 }), matrix({ at: [-0.32, 0, 0.66] }));
  // 中控通道
  bin.add("dash", softBox([1.15, 0.22, 0.26], { sharp: 1.2, cuts: [4, 2, 2], shape: (x, y, z) => [x, y, z + (z > 0 && x > 0.4 ? 0.25 : 0)] }), matrix({ at: [1.45, 0, floor + 0.14] }));
  // 仪表台：向驾乘人员一侧收弧
  bin.add("dash", softBox([0.52, 1.46, 0.24], { sharp: 1.1, cuts: [3, 6, 2], shape: (x, y, z) => [x - 0.18 * (1 - y * y) * (x < 0 ? 1 : 0.4), y, z * (x < 0 ? 0.8 : 1)] }), matrix({ at: [2.12, 0, 0.8] }));
  bin.add("seatLight", softBox([0.03, 1.36, 0.05], { sharp: 1, cuts: [1, 6, 1], shape: (x, y, z) => [x - 3.0 * (1 - y * y), y, z] }), matrix({ at: [1.875, 0, 0.8] }));
  // 悬浮中控屏
  bin.add("screen", new THREE.BoxGeometry(0.012, 0.36, 0.21), matrix({ at: [1.74, 0, 0.96], rot: [0, 0.16, 0] }));
  bin.add("dash", new THREE.BoxGeometry(0.02, 0.375, 0.225), matrix({ at: [1.753, 0, 0.958], rot: [0, 0.16, 0] }));

  const seat = (x, y, rear = false) => {
    const w = rear ? 0.6 : 0.5;
    const key = "seat";
    bin.add(key, softBox([0.54, w, 0.17], { sharp: 0.7, cuts: [3, 4, 2], shape: (a, b, c) => [a, b, c + (c > 0 && Math.abs(b) > 0.9 ? 0.35 : 0)] }), matrix({ at: [x + 0.06, y, floor + 0.2], rot: [0, -0.09, 0] }));
    bin.add(key, softBox([0.15, w, 0.62], { sharp: 0.7, cuts: [2, 4, 3], shape: (a, b, c) => [a + (a > 0 && Math.abs(b) > 0.9 ? 0.5 : 0), b * (c > 0.9 ? 0.82 : 1), c] }), matrix({ at: [x - 0.27, y, floor + 0.49], rot: [0, -0.28, 0] }));
    bin.add(key, softBox([0.085, 0.26, 0.15], { sharp: 0.5 }), matrix({ at: [x - 0.385, y, floor + 0.86], rot: [0, -0.2, 0] }));
    bin.add("seatLight", softBox([0.05, w * 0.5, 0.4], { sharp: 0.8, cuts: [1, 2, 2] }), matrix({ at: [x - 0.215, y, floor + 0.47], rot: [0, -0.28, 0] }));
    bin.add("seatLight", softBox([0.4, w * 0.5, 0.05], { sharp: 0.8, cuts: [2, 2, 1] }), matrix({ at: [x + 0.06, y, floor + 0.27], rot: [0, -0.09, 0] }));
  };
  for (const y of [0.37, -0.37]) {
    seat(1.32, y);
    seat(0.4, y * 0.98, true);
  }
  return bin.build();
}

/** 方向盘单独成组：随 δ × 传动比 旋转。局部轴线为 x（朝向驾驶员） */
export function buildSteeringWheel() {
  const bin = new PartBin();
  const ring = new THREE.TorusGeometry(0.178, 0.0155, 14, 56).rotateY(Math.PI / 2);
  bin.add("dash", ring);
  bin.add("dash", softBox([0.05, 0.15, 0.1], { sharp: 0.7 }), matrix({ at: [0.01, 0, 0] }));
  bin.add("dash", softBox([0.022, 0.32, 0.034], { sharp: 0.9 }), matrix({ at: [0.004, 0, 0] }));
  bin.add("dash", softBox([0.022, 0.034, 0.17], { sharp: 0.9 }), matrix({ at: [0.004, 0, -0.085] }));
  // 12 点钟方向标记，便于观察转角
  bin.add("accent", new THREE.TorusGeometry(0.178, 0.0165, 10, 10, 0.3).rotateZ(Math.PI / 2 - 0.15).rotateY(Math.PI / 2));
  return bin.build();
}

/** 三电与悬架。返回 { parts, rackX, knuckle } 供转向联动使用 */
export function buildChassis(d) {
  const bin = new PartBin();
  const wb = d.wheelbase;
  const rw = d.wheelRadius;
  const half = d.track / 2;
  // 电池包：壳体 + 2 × 8 模组 + 横梁
  bin.add("frame", softBox([1.86, 1.36, 0.028], { sharp: 2, level: 2 }), matrix({ at: [1.4, 0, 0.225] }));
  for (const s of [1, -1]) bin.add("frame", softBox([1.98, 0.07, 0.12], { sharp: 1.6, level: 2, cuts: [4, 1, 1] }), matrix({ at: [1.4, s * 0.71, 0.27] }));
  for (const x of [0.46, 2.34]) bin.add("frame", softBox([0.07, 1.4, 0.12], { sharp: 1.6, level: 2 }), matrix({ at: [x, 0, 0.27] }));
  for (let i = 0; i < 8; i += 1) {
    for (const s of [1, -1]) {
      const x = 0.62 + i * 0.223;
      bin.add("module", softBox([0.2, 0.62, 0.095], { sharp: 1.8, level: 2 }), matrix({ at: [x, s * 0.335, 0.295] }));
      for (let k = 0; k < 6; k += 1) bin.add("frame", new THREE.BoxGeometry(0.15, 0.012, 0.006), matrix({ at: [x, s * (0.09 + k * 0.098), 0.345] }));
      bin.add("busbar", new THREE.BoxGeometry(0.07, 0.03, 0.012), matrix({ at: [x + 0.11, s * 0.06, 0.348] }));
    }
  }
  // 后驱动单元：电机 + 减速器 + 逆变器
  bin.add("motor", cylinderY(0.125, 0.34, 40), matrix({ at: [0.02, 0.1, rw] }));
  for (let i = 0; i < 11; i += 1) bin.add("motor", cylinderY(0.134, 0.012, 40), matrix({ at: [0.02, -0.04 + i * 0.028, rw] }));
  bin.add("motor", cylinderY(0.155, 0.15, 40), matrix({ at: [0.0, -0.16, rw] }));
  bin.add("motor", softBox([0.34, 0.36, 0.13], { sharp: 1.2 }), matrix({ at: [0.12, 0.08, rw + 0.18] }));
  bin.add("motor", cylinderY(0.09, 0.26, 32), matrix({ at: [wb, 0.06, rw] }));
  bin.add("motor", cylinderY(0.12, 0.12, 32), matrix({ at: [wb, -0.13, rw] }));
  for (const x of [0, wb]) {
    for (const s of [1, -1]) {
      bin.add("steel", cylinderY(0.018, half - 0.32, 16), matrix({ at: [x, s * (0.2 + (half - 0.28) / 2), rw] }));
      for (const y of [0.27, half - 0.17]) bin.add("rubber", cylinderY(0.045, 0.09, 20, 0.028), matrix({ at: [x, s * y, rw], rot: [0, 0, s > 0 ? 0 : Math.PI] }));
      // 双叉臂
      const y0 = 0.36;
      const y1 = half - 0.15;
      for (const [z, k] of [[0.2, 1], [0.5, 0.72]]) {
        bin.add("steel", tube([[x - 0.2 * k, s * y0, z], [x - 0.09 * k, s * lerp(y0, y1, 0.6), z], [x, s * y1, z + 0.005]], 0.016, { segments: 14 }));
        bin.add("steel", tube([[x + 0.2 * k, s * y0, z], [x + 0.09 * k, s * lerp(y0, y1, 0.6), z], [x, s * y1, z + 0.005]], 0.016, { segments: 14 }));
      }
      // 减振器 + 螺旋弹簧
      const base = new THREE.Vector3(x + 0.07, s * (y1 - 0.09), 0.22);
      const top = new THREE.Vector3(x + 0.03, s * (y1 - 0.2), 0.74);
      const axis = top.clone().sub(base);
      const m = new THREE.Matrix4().compose(base, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis.clone().normalize()), new THREE.Vector3(1, 1, 1));
      const L = axis.length();
      bin.add("steel", cylinderZ(0.024, L * 0.55, 18), m.clone().multiply(matrix({ at: [0, 0, L * 0.28] })));
      bin.add("disc", cylinderZ(0.011, L * 0.5, 12), m.clone().multiply(matrix({ at: [0, 0, L * 0.74] })));
      const coil = Array.from({ length: 97 }, (_, i) => {
        const a = (i / 96) * Math.PI * 2 * 7;
        return [0.052 * Math.cos(a), 0.052 * Math.sin(a), L * (0.36 + 0.58 * (i / 96))];
      });
      bin.add("spring", tube(coil, 0.0068, { segments: 260, sides: 7 }), m);
    }
    bin.add("frame", softBox([0.09, 0.86, 0.06], { sharp: 1.2, level: 2 }), matrix({ at: [x - 0.24, 0, 0.21] }));
    bin.add("frame", softBox([0.09, 0.86, 0.06], { sharp: 1.2, level: 2 }), matrix({ at: [x + 0.24, 0, 0.21] }));
    for (const s of [1, -1]) bin.add("frame", softBox([0.56, 0.07, 0.06], { sharp: 1.2, level: 2 }), matrix({ at: [x, s * 0.4, 0.21] }));
  }
  // 电动助力转向机壳体与转向管柱
  const rackX = wb - 0.17;
  bin.add("motor", cylinderY(0.03, 0.62, 20), matrix({ at: [rackX, 0, 0.3] }));
  bin.add("motor", cylinderY(0.055, 0.14, 24), matrix({ at: [rackX - 0.05, -0.12, 0.35] }));
  bin.add("steel", tube([[rackX, 0.3, 0.31], [rackX - 0.16, 0.34, 0.46], [1.98, 0.37, 0.77]], 0.013, { segments: 20 }));
  // 域控制器与雷达线束：12 路探头汇聚到泊车控制器
  const ecu = [0.12, 0, 0.62];
  bin.add("module", softBox([0.26, 0.36, 0.045], { sharp: 1.6, level: 2 }), matrix({ at: ecu }));
  for (let i = 0; i < 9; i += 1) bin.add("motor", new THREE.BoxGeometry(0.22, 0.008, 0.02), matrix({ at: [ecu[0], -0.14 + i * 0.035, ecu[2] + 0.03] }));
  const layout = ultrasonicLayout({ wheelbase: wb, frontOverhang: d.front - wb, rearOverhang: d.rearOverhang, length: d.length, width: d.width });
  for (const s of layout) {
    const side = Math.sign(s.y) || 1;
    const z = s.x > 0 ? 0.5 : 0.58;
    const isCorner = s.kind === "UPA" && Math.abs(s.y) > d.width * 0.3;
    const yIn = isCorner ? side * 0.62 : Math.max(-0.83, Math.min(0.83, s.y));
    const depth = isCorner ? 0.17 : s.kind === "UPA" ? 0.07 : 0;
    const end = [s.kind === "APA" ? s.x : s.x > 0 ? d.front - depth : -d.rearOverhang + depth, yIn, z];
    const lane = side * (0.75 + 0.012 * (layout.indexOf(s) % 4));
    const path = s.x > 1
      ? [ecu, [0.3, side * 0.5, 0.52], [0.7, lane, 0.36], [2.05, lane, 0.36], [2.35, side * 0.52, 0.52], [d.front - 0.32, yIn * 0.94, 0.52], end]
      : [ecu, [-0.1, yIn * 0.4, 0.62], [-0.5, yIn * 0.8, 0.6], end];
    bin.add("harness", tube(path, 0.0055, { segments: 60, sides: 6, tension: 0.4 }));
    bin.add("sensorCore", cylinderX(0.017, 0.045, 16), matrix({ at: end, rot: [0, 0, s.yaw] }));
  }
  bin.add("sensorCore", softBox([0.05, 0.08, 0.05], { sharp: 0.8, level: 2 }), matrix({ at: [1.72, 0, 1.27] }));
  return { parts: bin.build(), rackX, armBack: -0.17, armIn: 0.13 };
}
