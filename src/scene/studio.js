/**
 * 摄影棚环境：用一组柔光箱生成 PMREM 环境贴图。
 * 车漆与玻璃的质感几乎全部来自这里——长条灯带会在车身上拉出连续高光，
 * 曲面是否光顺一眼可见（汽车设计里称为“斑马线检查”）。
 */

import * as THREE from "three";

const RIGS = {
  day: {
    shell: 0xd5dbe4, shellGain: 0.3, floor: 0x3a3d43, floorGain: 0.35,
    boxes: [
      // [方位角°, 仰角°, 距离, 宽, 高, 强度, 颜色]
      { az: 90, el: 50, w: 22, h: 2.2, gain: 9, color: 0xffffff },
      { az: -90, el: 46, w: 22, h: 1.8, gain: 8, color: 0xf3f7ff },
      { az: 90, el: 13, w: 20, h: 0.9, gain: 3.2, color: 0xffffff },
      { az: -90, el: 12, w: 20, h: 0.9, gain: 3, color: 0xffffff },
      { az: 0, el: 28, w: 7, h: 2.4, gain: 4.5, color: 0xfff6ea },
      { az: 180, el: 24, w: 7, h: 2.4, gain: 4, color: 0xeaf1ff },
      { az: 0, el: 90, w: 2.2, h: 15, gain: 6, color: 0xffffff },
    ],
  },
  night: {
    shell: 0x0c0d11, shellGain: 0.6, floor: 0x050608, floorGain: 0.5,
    boxes: [
      { az: 90, el: 58, w: 18, h: 0.9, gain: 7, color: 0xdfe9ff },
      { az: -90, el: 54, w: 18, h: 0.9, gain: 5.5, color: 0xcfdfff },
      { az: 90, el: 11, w: 16, h: 0.35, gain: 2.2, color: 0xbfd4ff },
      { az: -90, el: 11, w: 16, h: 0.35, gain: 2, color: 0xbfd4ff },
      { az: 0, el: 20, w: 5, h: 0.8, gain: 2.4, color: 0xffe2bd },
      { az: 0, el: 90, w: 1.2, h: 14, gain: 3.5, color: 0xf2f6ff },
    ],
  },
};

export function createStudioEnvironment(renderer, mode) {
  const rig = RIGS[mode];
  const scene = new THREE.Scene();
  const sphere = new THREE.SphereGeometry(20, 48, 24);
  const colors = [];
  const up = new THREE.Color(rig.shell).multiplyScalar(rig.shellGain);
  const down = new THREE.Color(rig.floor).multiplyScalar(rig.floorGain);
  const p = sphere.attributes.position;
  for (let i = 0; i < p.count; i += 1) {
    const t = THREE.MathUtils.smoothstep(p.getY(i) / 20, -0.12, 0.16);
    const c = down.clone().lerp(up, t);
    colors.push(c.r, c.g, c.b);
  }
  sphere.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  scene.add(new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  for (const b of rig.boxes) {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(b.color).multiplyScalar(b.gain), side: THREE.DoubleSide });
    const box = new THREE.Mesh(new THREE.PlaneGeometry(b.w, b.h), mat);
    const az = (b.az * Math.PI) / 180;
    const el = (b.el * Math.PI) / 180;
    box.position.set(Math.cos(az) * Math.cos(el), Math.sin(el), -Math.sin(az) * Math.cos(el)).multiplyScalar(10);
    box.up.set(0, 1, 0);
    if (b.el > 85) box.up.set(1, 0, 0);
    box.lookAt(0, 0, 0);
    scene.add(box);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(scene, 0.012, 0.1, 60).texture;
  pmrem.dispose();
  scene.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  return texture;
}
