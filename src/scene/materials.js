/** 全场景共用材质。昼夜切换只改数值，不重新编译着色器。 */

import * as THREE from "three";

export const COLORS = {
  accent: 0x0071e3,
  forward: 0x1f8bff,
  reverse: 0xff8a1f,
  danger: 0xff3b30,
  warning: 0xffb020,
  ok: 0x30d158,
};

const std = (o) => new THREE.MeshStandardMaterial(o);
const phys = (o) => new THREE.MeshPhysicalMaterial(o);
const glow = (color, intensity, base = color) => std({ color: base, emissive: color, emissiveIntensity: intensity, roughness: 0.4 });

export function paint(color, metal = 0.55) {
  return phys({ color, metalness: metal, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.035, shadowSide: THREE.DoubleSide });
}

/** 汽车零件材质表；键名与 details.js / wheel.js / interior.js 中的零件桶一致 */
export function createCarMaterials(color) {
  const m = {
    paint: paint(color),
    gloss: phys({ color: 0x07080a, roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03 }),
    glass: phys({ color: 0x0c1218, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.42, envMapIntensity: 1.25, depthWrite: false }),
    privacy: phys({ color: 0x0a0d11, roughness: 0.05, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.1 }),
    trim: std({ color: 0x15171a, roughness: 0.62, metalness: 0.05 }),
    seam: std({ color: 0x050607, roughness: 0.9 }),
    seamLight: std({ color: 0x34383d, roughness: 0.45, metalness: 0.4 }),
    chrome: std({ color: 0xd4d8dc, roughness: 0.16, metalness: 1 }),
    lens: phys({ color: 0x101317, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.02 }),
    drl: glow(0xf4f8ff, 3.2, 0xffffff),
    drlOff: std({ color: 0xe9edf2, roughness: 0.25, metalness: 0.1 }),
    lamp: glow(0xf4f8ff, 0.6, 0xe8eef6),
    tail: glow(0xff1a10, 1.8, 0x7a0a06),
    tailOff: phys({ color: 0x7d0d0a, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.04 }),
    brake: glow(0xff1408, 0, 0x5a0907),
    turn: glow(0xff9500, 0, 0x7a4a10),
    reverse: glow(0xffffff, 0, 0xd8dce0),
    reflector: std({ color: 0xb01712, roughness: 0.25 }),
    plate: std({ color: 0xdfe2e6, roughness: 0.5 }),
    plateEv: std({ color: 0xd2efdc, roughness: 0.5 }),
    sensor: std({ color: 0x2c3036, roughness: 0.35, metalness: 0.5 }),
    cavity: std({ color: 0x0b0c0e, roughness: 0.95, side: THREE.DoubleSide }),
    liner: std({ color: 0x1a1c20, roughness: 0.95, side: THREE.BackSide }),
    rubber: std({ color: 0x141516, roughness: 0.86 }),
    rim: std({ color: 0xc3c8ce, roughness: 0.24, metalness: 0.95 }),
    rimDark: std({ color: 0x24272b, roughness: 0.45, metalness: 0.6 }),
    disc: std({ color: 0xa3a8ad, roughness: 0.32, metalness: 0.95 }),
    caliper: phys({ color: COLORS.accent, roughness: 0.35, clearcoat: 0.6 }),
    carpet: std({ color: 0x1b1d21, roughness: 1 }),
    dash: std({ color: 0x24272c, roughness: 0.75 }),
    seat: std({ color: 0xc9c5bd, roughness: 0.72 }),
    seatLight: std({ color: 0xe6e2da, roughness: 0.7 }),
    screen: glow(0x3d9bff, 0.9, 0x0a1522),
    accent: glow(COLORS.accent, 0.7),
    // 底盘
    frame: std({ color: 0x8d939a, roughness: 0.38, metalness: 0.85 }),
    module: std({ color: 0x2f6fd0, roughness: 0.42, metalness: 0.35 }),
    busbar: std({ color: 0xe07b1c, roughness: 0.3, metalness: 0.8 }),
    motor: std({ color: 0xb9bec4, roughness: 0.34, metalness: 0.9 }),
    steel: std({ color: 0x5b6067, roughness: 0.35, metalness: 0.9 }),
    spring: std({ color: 0xff8a1f, roughness: 0.4, metalness: 0.3 }),
    harness: glow(COLORS.forward, 1.1),
    sensorCore: glow(COLORS.forward, 1.6),
  };
  return m;
}
