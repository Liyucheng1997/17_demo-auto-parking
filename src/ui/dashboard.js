/**
 * 驾驶舱：方向盘（= 前轮转角 × 转向传动比）、挡位、车速、12 路超声波雷达。
 */

import { ultrasonicLayout } from "../model/vehicle.js";
import { theme } from "./theme.js";

const FONT = '-apple-system, "SF Pro Display", "PingFang SC", "Microsoft YaHei", sans-serif';

export class Dashboard {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
  }

  resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
  }

  render({ vehicle, state, gear = "P", readings = [] }) {
    if (!this.w) this.resize();
    if (!this.w) return;
    const { ctx, w, h, dpr } = this;
    const c = theme();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const delta = state?.delta || 0;
    const wheelDeg = ((delta * 180) / Math.PI) * vehicle.steeringRatio;
    const top = h * 0.5;

    this.#wheel(c, 46, top / 2 + 2, Math.min(42, top / 2 - 4), wheelDeg);

    // 车速与挡位
    const x = w - 2;
    ctx.textAlign = "right";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = c.text;
    ctx.font = `600 38px ${FONT}`;
    ctx.fillText((gear === "P" ? 0 : Math.abs(state?.v || 0) * 3.6).toFixed(1), x - 38, top / 2 + 8);
    ctx.font = `400 13px ${FONT}`;
    ctx.fillStyle = c.text2;
    ctx.fillText("km/h", x, top / 2 + 8);
    ctx.font = `600 14px ${FONT}`;
    ["D", "N", "R", "P"].forEach((g, i) => {
      ctx.fillStyle = g === gear ? (g === "R" ? c.reverse : c.primary) : c.text4;
      ctx.fillText(g, x - i * 24, top / 2 + 34);
    });
    ctx.textAlign = "left";
    ctx.font = `400 12px ${FONT}`;
    ctx.fillStyle = c.text2;
    ctx.fillText(`${Math.round(wheelDeg)}°`, 100, top / 2 + 34);

    this.#radar(c, vehicle, readings, top + 4, h - top - 4);
  }

  #wheel(c, cx, cy, r, deg) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-deg * Math.PI) / 180);
    ctx.lineCap = "round";
    ctx.strokeStyle = c.text;
    ctx.lineWidth = r * 0.15;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
    ctx.stroke();
    // 三辐与中央护盖
    ctx.fillStyle = c.text;
    ctx.beginPath();
    ctx.moveTo(-r * 0.88, -r * 0.1);
    ctx.quadraticCurveTo(0, -r * 0.34, r * 0.88, -r * 0.1);
    ctx.lineTo(r * 0.88, r * 0.1);
    ctx.quadraticCurveTo(r * 0.36, r * 0.12, r * 0.13, r * 0.42);
    ctx.lineTo(r * 0.1, r * 0.88);
    ctx.lineTo(-r * 0.1, r * 0.88);
    ctx.lineTo(-r * 0.13, r * 0.42);
    ctx.quadraticCurveTo(-r * 0.36, r * 0.12, -r * 0.88, r * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = c.primary;
    ctx.lineCap = "butt";
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.92, -Math.PI / 2 - 0.14, -Math.PI / 2 + 0.14);
    ctx.stroke();
    ctx.restore();
  }

  #radar(c, vehicle, readings, y0, height) {
    const ctx = this.ctx;
    const scale = Math.min((this.w - 110) / 7.2, height / 3.9);
    const off = vehicle.length / 2 - vehicle.rearOverhang;
    ctx.save();
    ctx.translate(scale * 3.4, y0 + height / 2);
    // 车身俯视轮廓
    const L = vehicle.length * scale;
    const W = vehicle.width * scale;
    ctx.fillStyle = c.fill;
    ctx.beginPath();
    ctx.roundRect(-L / 2, -W / 2, L, W, [W * 0.28, W * 0.42, W * 0.42, W * 0.28]);
    ctx.fill();
    ctx.fillStyle = c.text4;
    const glass = (pts) => {
      ctx.beginPath();
      pts.forEach(([a, b], i) => (i ? ctx.lineTo(a * L, b * W) : ctx.moveTo(a * L, b * W)));
      ctx.closePath();
      ctx.fill();
    };
    glass([[0.2, -0.38], [0.2, 0.38], [0.07, 0.31], [0.07, -0.31]]);
    glass([[-0.31, -0.33], [-0.31, 0.33], [-0.18, 0.3], [-0.18, -0.3]]);
    for (const s of ultrasonicLayout(vehicle)) {
      const d = readings.find((r) => r.id === s.id)?.distance ?? null;
      const color = d === null ? c.fillHover : d < 0.3 ? c.danger : d < 0.6 ? c.reverse : d < 1.2 ? c.caution : c.success;
      const bars = d === null ? 1 : d < 0.3 ? 1 : d < 0.6 ? 2 : 3;
      ctx.strokeStyle = color;
      ctx.lineCap = "round";
      ctx.lineWidth = 2.6;
      for (let i = 0; i < bars; i += 1) {
        ctx.globalAlpha = i === bars - 1 ? 1 : 0.35;
        ctx.beginPath();
        ctx.arc((s.x - off) * scale, -s.y * scale, (0.34 + i * 0.26) * scale, -s.yaw - 0.42, -s.yaw + 0.42);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    const nearest = readings.reduce((m, r) => (r.distance !== null && r.distance < m ? r.distance : m), Infinity);
    const seen = Number.isFinite(nearest);
    ctx.textAlign = "right";
    ctx.fillStyle = seen && nearest < 0.3 ? c.danger : c.text;
    ctx.font = `600 20px ${FONT}`;
    ctx.fillText(seen ? `${nearest.toFixed(2)} m` : "--", this.w - 2, y0 + height / 2 + 4);
    ctx.fillStyle = c.text2;
    ctx.font = `400 12px ${FONT}`;
    ctx.fillText(seen ? "最近障碍" : "无回波", this.w - 2, y0 + height / 2 + 22);
  }
}
