import test from "node:test";
import assert from "node:assert/strict";
import { buildBody, compileDesign } from "../src/scene/car/body.js";
import { DESIGNS, DESIGN_BY_MODEL } from "../src/scene/car/designs.js";
import { profile } from "../src/scene/geo/curves.js";
import { edgeKey, subdivide } from "../src/scene/geo/subdiv.js";
import { createParkingLot, parkedCars } from "../src/model/parkingLot.js";
import { DEFAULT_VEHICLE } from "../src/model/vehicle.js";

const bodies = Object.fromEntries(Object.entries(DESIGNS).map(([k, d]) => [k, buildBody(d, 2)]));

test("型线插值：过型值点且不过冲", () => {
  const f = profile([[0, 1], [1, 2], [2, 2], [4, 0]]);
  for (const [x, y] of [[0, 1], [1, 2], [2, 2], [4, 0]]) assert.ok(Math.abs(f(x) - y) < 1e-12);
  for (let x = 0; x <= 4; x += 0.05) assert.ok(f(x) <= 2 + 1e-9 && f(x) >= -1e-9);
});

test("细分曲面：立方体收缩为类球体，全锐边立方体保持原形", () => {
  const verts = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]];
  const faces = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  const radius = (m) => Math.max(...m.verts.map((v) => Math.hypot(...v)));
  assert.ok(radius(subdivide({ verts, faces }, 3)) < 1.2);
  const crease = new Map();
  for (const f of faces) f.forEach((a, i) => crease.set(edgeKey(a, f[(i + 1) % 4]), 10));
  assert.ok(Math.abs(radius(subdivide({ verts, faces, crease }, 3)) - Math.sqrt(3)) < 1e-9);
});

for (const [name, body] of Object.entries(bodies)) {
  test(`车身 ${name}：外廓等于标称尺寸，左右对称，无无效顶点`, () => {
    const d = body.design;
    const v = body.quads.verts;
    const xs = v.map((p) => p[0]);
    const ys = v.map((p) => p[1]);
    assert.ok(v.every((p) => p.every(Number.isFinite)));
    assert.ok(Math.abs(Math.min(...xs) + d.rearOverhang) < 1e-6);
    assert.ok(Math.abs(Math.max(...xs) - (d.length - d.rearOverhang)) < 1e-6);
    assert.ok(Math.abs(Math.max(...ys) - d.width / 2) < 1e-6);
    assert.ok(Math.abs(Math.min(...ys) + d.width / 2) < 1e-6);
    assert.ok(Math.abs(body.height - d.height) < 0.03, `车高 ${body.height}`);
  });

  test(`车身 ${name}：轮拱容纳车轮且间隙均匀`, () => {
    const d = compileDesign(body.design);
    // 用细分三次的裙边边线检查：轮心上方与两侧到车身边缘的距离
    const fine = buildBody(DESIGNS[name], 3).quads.verts.filter((p) => p[1] > d.width / 2 - 0.12);
    for (const cx of [0, d.wheelbase]) {
      const near = fine.map((p) => Math.hypot(p[0] - cx, p[2] - d.wheelRadius)).filter((r) => r < d.archRadius + 0.2);
      const min = Math.min(...near);
      assert.ok(min > d.wheelRadius + 0.005, `轮拱与轮胎干涉：${min.toFixed(3)}`);
      assert.ok(min < d.wheelRadius + 0.09, `轮拱间隙过大：${min.toFixed(3)}`);
    }
  });
}

test("本车造型与运动学参数一致", () => {
  for (const key of ["length", "width", "wheelbase", "rearOverhang", "track", "wheelRadius"]) assert.equal(DESIGNS.ego[key], DEFAULT_VEHICLE[key], key);
});

test("每辆社会车辆都有同尺寸的造型", () => {
  for (const car of parkedCars(createParkingLot())) {
    const d = DESIGNS[DESIGN_BY_MODEL[car.model]];
    assert.ok(d, car.model);
    assert.equal(d.length, car.length);
    assert.equal(d.width, car.width);
  }
});
