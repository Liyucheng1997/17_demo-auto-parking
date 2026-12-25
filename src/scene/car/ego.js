/**
 * 本车：完整的层级模型。
 *   group（后轴中心，随位姿运动）
 *     ├ sprung   簧上质量：车身、玻璃、灯具、座舱（随加减速轻微俯仰）
 *     ├ chassis  三电与悬架（透视模式显现）
 *     └ wheels   转向节 → 车轮（阿克曼转角 + 按里程滚动）+ 转向拉杆联动
 */

import * as THREE from "three";
import { ackermannAngles } from "../../model/vehicle.js";
import { createCarMaterials } from "../materials.js";
import { DESIGNS } from "./designs.js";
import { buildShell } from "./details.js";
import { buildChassis, buildInterior, buildSteeringWheel } from "./interior.js";
import { buildWheel } from "./wheel.js";

const SHELL_FADE = ["paint", "gloss", "glass", "trim", "seam", "seamLight", "lens", "cavity", "liner", "plateEv", "reflector", "carpet", "dash", "seat", "seatLight"];

export class EgoCar {
  constructor({ color = 0x0a55c4 } = {}) {
    this.materials = createCarMaterials(color);
    this.group = new THREE.Group();
    this.sprung = new THREE.Group();
    this.chassis = new THREE.Group();
    this.group.add(this.sprung, this.chassis);
    this.xray = 0;
    this.spin = 0;
    this.last = null;
    this.pitch = 0;

    const { design, parts } = buildShell(DESIGNS.ego, { hero: true, level: 3 });
    this.design = design;
    this.#mount(this.sprung, parts);
    const liner = new THREE.Mesh(parts.get("paint"), this.materials.liner);
    this.sprung.add(liner);
    this.#mount(this.sprung, buildInterior(design));

    this.steeringWheel = new THREE.Group();
    this.#mount(this.steeringWheel, buildSteeringWheel());
    this.steeringMount = new THREE.Group();
    this.steeringMount.position.set(1.83, 0.37, 0.86);
    this.steeringMount.rotation.y = 0.42;
    this.steeringMount.add(this.steeringWheel);
    this.sprung.add(this.steeringMount);

    const chassis = buildChassis(design);
    this.link = chassis;
    this.#mount(this.chassis, chassis.parts);

    // 车轮
    const wheel = buildWheel(design, { hero: true });
    this.wheels = [];
    const y = design.track / 2 + 0.012;
    for (const [x, side] of [[0, 1], [0, -1], [design.wheelbase, 1], [design.wheelbase, -1]]) {
      const knuckle = new THREE.Group();
      knuckle.position.set(x, side * y, design.wheelRadius);
      const flip = new THREE.Group();
      if (side < 0) flip.rotation.z = Math.PI;
      const rotor = new THREE.Group();
      this.#mount(rotor, wheel.spin);
      this.#mount(flip, wheel.fixed);
      flip.add(rotor);
      knuckle.add(flip);
      this.group.add(knuckle);
      this.wheels.push({ knuckle, rotor, side, front: x > 0 });
    }
    // 转向横拉杆与转向臂（随转角实时求解）
    this.rods = [1, -1].map((side) => {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 1, 12), this.materials.steel);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 1, 12), this.materials.accent);
      const joint = new THREE.Mesh(new THREE.SphereGeometry(0.022, 16, 12), this.materials.accent);
      this.chassis.add(rod, arm, joint);
      return { side, rod, arm, joint };
    });

    // 前照灯与倒车灯的真实光源（夜间模式）
    this.headlights = [1, -1].map((side) => {
      const light = new THREE.SpotLight(0xf1f5ff, 0, 22, 0.46, 0.75, 1.5);
      light.position.set(design.front - 0.12, side * 0.66, 0.66);
      light.target.position.set(design.front + 7, side * 1.0, 0);
      this.sprung.add(light, light.target);
      return light;
    });
    this.reverseLight = new THREE.SpotLight(0xffffff, 0, 9, 0.85, 0.9, 1.5);
    this.reverseLight.position.set(-design.rearOverhang - 0.02, 0, 0.86);
    this.reverseLight.target.position.set(-design.rearOverhang - 3, 0, 0);
    this.sprung.add(this.reverseLight, this.reverseLight.target);

    this.fade = SHELL_FADE.map((key) => {
      const m = this.materials[key];
      return { m, opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite };
    });
    this.setXray(0);
    this.setSteer(0);
  }

  #mount(parent, parts) {
    for (const [key, geometry] of parts) {
      const mesh = new THREE.Mesh(geometry, this.materials[key]);
      mesh.name = key;
      mesh.castShadow = !["glass", "seam", "harness"].includes(key);
      mesh.receiveShadow = !["glass"].includes(key);
      if (key === "glass") mesh.renderOrder = 5;
      parent.add(mesh);
    }
  }

  /** 位姿更新；车轮滚动角由相邻两帧位移沿车身方向的投影累积，回看时间轴也保持一致 */
  setPose({ x, y, theta, delta = 0 }, dt = 0.016) {
    this.group.position.set(x, y, 0);
    this.group.rotation.z = theta;
    if (this.last) {
      const ds = (x - this.last.x) * Math.cos(theta) + (y - this.last.y) * Math.sin(theta);
      if (Math.abs(ds) < 1.5) {
        this.spin += ds / this.design.wheelRadius;
        const v = ds / Math.max(dt, 1e-3);
        const a = (v - (this.last.v || 0)) / Math.max(dt, 1e-3);
        const goal = THREE.MathUtils.clamp(-a * 0.0035, -0.008, 0.008);
        this.pitch += (goal - this.pitch) * Math.min(1, dt * 5);
        this.last = { x, y, v };
      } else this.last = { x, y, v: 0 };
    } else this.last = { x, y, v: 0 };
    this.sprung.rotation.y = this.pitch;
    for (const w of this.wheels) w.rotor.rotation.y = w.side * this.spin;
    this.setSteer(delta);
  }

  setSteer(delta) {
    const d = this.design;
    const { left, right } = ackermannAngles(d, delta);
    for (const w of this.wheels) if (w.front) w.knuckle.rotation.z = w.side > 0 ? left : right;
    this.steeringWheel.rotation.x = -delta * 15.5;
    // 转向臂末端由车轮转角决定，齿条位移取两侧平均，拉杆连接两者
    const pivotY = d.track / 2 - 0.13;
    const rackY = 0.33;
    const { armBack, armIn } = this.link;
    const tip = (side, a) => {
      const ox = armBack;
      const oy = -side * armIn * 0.35;
      return new THREE.Vector3(d.wheelbase + ox * Math.cos(a) - oy * Math.sin(a), side * pivotY + ox * Math.sin(a) + oy * Math.cos(a), 0.3);
    };
    const tl = tip(1, left);
    const tr = tip(-1, right);
    const rest = pivotY - armIn * 0.35;
    const shift = (tl.y - rest + (tr.y + rest)) / 2;
    for (const r of this.rods) {
      const t = r.side > 0 ? tl : tr;
      stretch(r.rod, new THREE.Vector3(this.link.rackX, r.side * rackY + shift, 0.3), t);
      stretch(r.arm, new THREE.Vector3(d.wheelbase, r.side * pivotY, 0.3), t);
      r.joint.position.copy(t);
    }
  }

  setLights({ brake = false, reverse = false, turn = 0, night = 0 }) {
    const M = this.materials;
    M.brake.emissiveIntensity = brake ? 5 : 0.15 * night;
    M.tail.emissiveIntensity = 1.3 + 1.2 * night;
    M.reverse.emissiveIntensity = reverse ? 4.5 : 0;
    M.turn.emissiveIntensity = turn * 5;
    M.lamp.emissiveIntensity = 0.5 + 8 * night;
    M.drl.emissiveIntensity = 2.4 + 2 * night;
    M.screen.emissiveIntensity = 0.7 + 0.5 * night;
    for (const l of this.headlights) l.intensity = 95 * night;
    this.reverseLight.intensity = reverse ? 10 * night + 1 : 0;
  }

  /** 0 = 正常车漆，1 = 透视：外壳淡化，三电 / 悬架 / 转向 / 线束显现 */
  setXray(t) {
    this.xray = t;
    this.chassis.visible = t > 0.01;
    for (const { m, opacity, transparent, depthWrite } of this.fade) {
      const on = t > 0.01;
      if (m.transparent !== (on || transparent)) {
        m.transparent = on || transparent;
        m.needsUpdate = true;
      }
      const ghost = m === this.materials.paint ? 0.16 : m === this.materials.glass ? 0.1 : 0.07;
      m.opacity = THREE.MathUtils.lerp(opacity, ghost, t);
      m.depthWrite = on ? false : depthWrite;
    }
  }
}

const UP = new THREE.Vector3(0, 1, 0);
function stretch(mesh, a, b) {
  const d = b.clone().sub(a);
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.scale.set(1, d.length(), 1);
  mesh.quaternion.setFromUnitVectors(UP, d.normalize());
}
