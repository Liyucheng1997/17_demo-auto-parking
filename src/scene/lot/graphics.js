/** 地面涂装、标识文字、尺寸标注所需的平面几何与文字贴图。 */

import * as THREE from "three";

const FONT = '"SF Pro Display", "Helvetica Neue", "PingFang SC", "Microsoft YaHei", Arial, sans-serif';

/** 矩形条，返回顶点数组（世界坐标，z 向上） */
export class FlatBuilder {
  constructor() {
    this.p = [];
  }

  quad(a, b, c, d) {
    this.p.push(...a, 0, ...b, 0, ...c, 0, ...a, 0, ...c, 0, ...d, 0);
    return this;
  }

  rect(x0, y0, x1, y1) {
    return this.quad([x0, y0], [x1, y0], [x1, y1], [x0, y1]);
  }

  line(a, b, w = 0.1) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    const nx = (-dy / l) * (w / 2);
    const ny = (dx / l) * (w / 2);
    return this.quad([a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]);
  }

  dashed(a, b, w, dash, gap) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const at = (s) => [a[0] + ((b[0] - a[0]) * s) / l, a[1] + ((b[1] - a[1]) * s) / l];
    for (let s = 0; s < l; s += dash + gap) this.line(at(s), at(Math.min(l, s + dash)), w);
    return this;
  }

  poly(points) {
    const v = points.map((p) => new THREE.Vector2(p[0], p[1]));
    for (const t of THREE.ShapeUtils.triangulateShape(v, [])) for (const i of t) this.p.push(points[i][0], points[i][1], 0);
    return this;
  }

  arrow(x, y, theta, k = 1) {
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const T = (u, v) => [x + k * (u * c - v * s), y + k * (u * s + v * c)];
    return this.poly([T(1.5, 0), T(0.45, 0.42), T(0.45, 0.13), T(-1.5, 0.13), T(-1.5, -0.13), T(0.45, -0.13), T(0.45, -0.42)]);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.p.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
    return g;
  }
}

/** 文字平面：height 为字高（m），在本地 XY 平面，锚点可选 */
export function textPlane(text, { height = 0.4, color = "#ffffff", weight = 600, align = "center", spacing = 0, material = {}, px = 128, lit = true } = {}) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const font = `${weight} ${px}px ${FONT}`;
  ctx.font = font;
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${spacing * px}px`;
  const w = Math.ceil(ctx.measureText(text).width + px * 0.2);
  const h = Math.ceil(px * 1.3);
  canvas.width = w;
  canvas.height = h;
  ctx.font = font;
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${spacing * px}px`;
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText(text, w / 2, h / 2 + px * 0.04);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;
  const k = height / (px * 0.74);
  const geometry = new THREE.PlaneGeometry(w * k, h * k);
  if (align === "left") geometry.translate((w * k) / 2, 0, 0);
  if (align === "right") geometry.translate((-w * k) / 2, 0, 0);
  const Mat = lit ? THREE.MeshStandardMaterial : THREE.MeshBasicMaterial;
  const mesh = new THREE.Mesh(geometry, new Mat({ map, color, transparent: true, depthWrite: false, ...(lit ? { roughness: 0.7 } : {}), ...material }));
  mesh.renderOrder = 1;
  return mesh;
}

/** 环氧地坪：细骨料噪声、伸缩缝、轮胎擦痕、车位区与车道的双色分区 */
export function floorTexture(lot, scale = 80) {
  const W = Math.round(lot.width * scale);
  const H = Math.round(lot.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const X = (x) => x * scale;
  const Y = (y) => H - y * scale;
  ctx.fillStyle = "#3b3e44";
  ctx.fillRect(0, 0, W, H);
  // 车位区略浅
  ctx.fillStyle = "#4b4f56";
  const { perpendicular: p } = lot.layout;
  ctx.fillRect(X(p.x0), Y(lot.height), X(p.width * p.count), X(lot.height - 25));
  ctx.fillRect(X(p.x0), Y(18.5), X(p.width * p.count), X(5.3));
  for (const slot of lot.slots) {
    if (slot.type !== "parallel") continue;
    ctx.fillRect(X(slot.center.x - slot.width / 2), Y(slot.center.y + slot.depth / 2), X(slot.width), X(slot.depth));
  }
  // 骨料噪声：小图案平铺，避免逐像素遍历大画布
  const n = 256;
  const noise = document.createElement("canvas");
  noise.width = n;
  noise.height = n;
  const nctx = noise.getContext("2d");
  const img = nctx.createImageData(n, n);
  let seed = 20240607;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < n * n; i += 1) {
    const r = rnd();
    const v = r > 0.985 ? 235 : r < 0.02 ? 10 : 128 + (rnd() - 0.5) * 120;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = r > 0.985 ? 60 : 26;
  }
  nctx.putImageData(img, 0, 0);
  ctx.fillStyle = ctx.createPattern(noise, "repeat");
  ctx.fillRect(0, 0, W, H);
  // 大尺度磨损
  for (let i = 0; i < 90; i += 1) {
    const x = rnd() * W;
    const y = rnd() * H;
    const r = (1 + rnd() * 3.5) * scale;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const light = rnd() > 0.5;
    g.addColorStop(0, light ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.06)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // 轮胎擦痕：车道上的弧线，拐入车位
  ctx.lineCap = "round";
  const skid = (path, alpha) => {
    for (const off of [-0.79, 0.79]) {
      ctx.strokeStyle = `rgba(12,13,15,${alpha})`;
      ctx.lineWidth = 0.19 * scale;
      ctx.beginPath();
      path(off);
      ctx.stroke();
    }
  };
  for (let i = 0; i < 9; i += 1) {
    const x = p.x0 + p.width * (Math.floor(rnd() * p.count) + 0.5);
    const up = rnd() > 0.5;
    const s = up ? 1 : -1;
    const y0 = up ? 21 : 22.6;
    const dir = rnd() > 0.5 ? 1 : -1;
    skid((o) => {
      ctx.moveTo(X(x - dir * 5.2), Y(y0 - s * o));
      ctx.bezierCurveTo(X(x - dir * 1.6), Y(y0 - s * o), X(x + dir * o), Y(y0 + s * 1.2), X(x + dir * o), Y(y0 + s * 5));
    }, 0.07 + rnd() * 0.08);
  }
  for (const y of [20.1, 23.4, 4.2, 7.2]) {
    skid((o) => {
      ctx.moveTo(X(2), Y(y + o * 0.9));
      ctx.lineTo(X(48), Y(y + o * 0.9 + 0.1));
    }, 0.09);
  }
  // 伸缩缝
  ctx.strokeStyle = "rgba(10,11,13,0.55)";
  ctx.lineWidth = Math.max(1, 0.018 * scale);
  ctx.beginPath();
  for (const x of [10, 17.5, 25, 32.5, 40]) {
    ctx.moveTo(X(x), 0);
    ctx.lineTo(X(x), H);
  }
  for (const y of [8.7, 18.5, 25]) {
    ctx.moveTo(0, Y(y));
    ctx.lineTo(W, Y(y));
  }
  ctx.stroke();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;
  return map;
}

/** 接触阴影：障碍物轮廓多级模糊叠加成一张地面遮蔽图 */
export class ContactShadow {
  constructor(lot, scale = 24) {
    this.lot = lot;
    this.scale = scale;
    this.canvas = document.createElement("canvas");
    this.canvas.width = Math.round(lot.width * scale);
    this.canvas.height = Math.round(lot.height * scale);
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.NoColorSpace;
    const material = new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: this.texture, transparent: true, depthWrite: false, opacity: 0.85, toneMapped: false });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(lot.width, lot.height).translate(lot.width / 2, lot.height / 2, 0), material);
    this.mesh.position.z = 0.0075;
    this.mesh.renderOrder = 2;
  }

  update(obstacles) {
    const ctx = this.canvas.getContext("2d");
    const { width: W, height: H } = this.canvas;
    const s = this.scale;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.shadowColor = "transparent";
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    // 用离屏形状的 shadowBlur 实现模糊，兼容不支持 ctx.filter 的浏览器
    const FAR = 4000;
    for (const [blur, alpha] of [[0.22, 0.5], [0.8, 0.3], [2.2, 0.18]]) {
      ctx.shadowBlur = blur * s * 2;
      ctx.shadowOffsetX = FAR;
      for (const o of obstacles) {
        const a = alpha * (o.kind === "cone" ? 0.6 : o.kind === "island" ? 0.5 : 1);
        ctx.shadowColor = `rgba(255,255,255,${a})`;
        ctx.beginPath();
        o.polygon.points.forEach((p, i) => {
          const x = p.x * s - FAR;
          const y = H - p.y * s;
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        });
        ctx.closePath();
        ctx.fillStyle = "#fff";
        ctx.fill();
      }
    }
    this.texture.needsUpdate = true;
  }
}

/** 柔边矩形阴影片，用于本车与底座 */
export function softShadowPlane(length, width, blur, opacity, radius = 0.4) {
  const s = Math.min(48, 1400 / (length + blur * 4));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((length + blur * 4) * s);
  canvas.height = Math.round((width + blur * 4) * s);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = "lighter";
  for (const [b, a] of [[blur, 0.62], [blur * 0.4, 0.38]]) {
    ctx.shadowBlur = b * s * 2;
    ctx.shadowOffsetX = 5000;
    ctx.shadowColor = `rgba(255,255,255,${a})`;
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.roundRect(blur * 2 * s - 5000, blur * 2 * s, length * s, width * s, radius * s);
    ctx.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(length + blur * 4, width + blur * 4),
    new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: map, transparent: true, depthWrite: false, opacity, toneMapped: false }),
  );
  mesh.renderOrder = 2;
  return mesh;
}
