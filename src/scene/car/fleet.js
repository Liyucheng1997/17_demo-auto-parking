/** 社会车辆：每种车型一套实例化网格，同车型共享几何，逐实例着色。 */

import * as THREE from "three";
import { createCarMaterials } from "../materials.js";
import { mergeAll } from "../geo/parts.js";
import { DESIGN_BY_MODEL, DESIGNS } from "./designs.js";
import { buildShell } from "./details.js";
import { buildWheel } from "./wheel.js";

/** 车漆只用黑白灰：让本车与算法图层成为画面里唯一的颜色 */
const PAINTS = [0xeceef0, 0xb9bec4, 0x5d636b, 0x24272c, 0xdcdedf, 0x858b93].map((c) => new THREE.Color(c));

const MAX = 32;

export class Fleet {
  constructor() {
    this.group = new THREE.Group();
    this.materials = createCarMaterials(0xffffff);
    this.materials.paint.metalness = 0.3;
    this.types = new Map();
    for (const key of ["hatch", "sedan", "suv", "mpv"]) this.types.set(key, this.#type(key));
  }

  #type(key) {
    const { design, parts } = buildShell(DESIGNS[key], { hero: false, level: 2 });
    const wheel = buildWheel(design);
    const y = design.track / 2 + 0.008;
    for (const [mat, g] of wheel.spin) {
      const four = [];
      for (const x of [0, design.wheelbase]) {
        four.push(g.clone().translate(x, y, design.wheelRadius));
        four.push(g.clone().rotateZ(Math.PI).translate(x, -y, design.wheelRadius));
      }
      const all = parts.has(mat) ? [parts.get(mat), ...four] : four;
      parts.set(mat, mergeAll(all));
    }
    // 几何原点移到车身中心，与 parkingLot 的停放位姿一致
    const shift = design.length / 2 - design.rearOverhang;
    const meshes = [];
    for (const [mat, g] of parts) {
      g.translate(-shift, 0, 0);
      const mesh = new THREE.InstancedMesh(g, this.materials[mat], MAX);
      mesh.count = 0;
      mesh.castShadow = ["paint", "privacy", "rubber", "cavity", "gloss"].includes(mat);
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.isPaint = mat === "paint";
      meshes.push(mesh);
      this.group.add(mesh);
    }
    return { design, meshes };
  }

  /** cars: parkingLot.parkedCars() 的结果 */
  update(cars) {
    const m = new THREE.Matrix4();
    const up = new THREE.Vector3(0, 0, 1);
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const count = new Map([...this.types.keys()].map((k) => [k, 0]));
    for (const car of cars) {
      const key = DESIGN_BY_MODEL[car.model] || "sedan";
      const i = count.get(key);
      count.set(key, i + 1);
      m.compose(new THREE.Vector3(car.pose.x, car.pose.y, 0), q.setFromAxisAngle(up, car.pose.theta), one);
      for (const mesh of this.types.get(key).meshes) {
        mesh.setMatrixAt(i, m);
        if (mesh.isPaint) mesh.setColorAt(i, PAINTS[car.color % PAINTS.length]);
      }
    }
    for (const [key, { meshes }] of this.types) {
      for (const mesh of meshes) {
        mesh.count = count.get(key);
        mesh.visible = mesh.count > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
  }
}
