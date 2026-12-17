// Original scene for this project (not derived from any other work).
// The camera of a frame, kept so the background can invert it per cell (roll is always 0).
export class Cam {
  scale = 1; camD = 7; yaw = 0; pitch = 0; cx = 0; cy = 0; cz = 0; midX = 0; midY = 0;
  cyw = 1; syw = 0; cp = 1; sp = 0;
  set(scale: number, camD: number, yaw: number, pitch: number, cx: number, cy: number, cz: number, midX: number, midY: number) {
    this.scale = scale; this.camD = camD; this.yaw = yaw; this.pitch = pitch; this.cx = cx; this.cy = cy; this.cz = cz; this.midX = midX; this.midY = midY;
    this.cyw = Math.cos(yaw); this.syw = Math.sin(yaw); this.cp = Math.cos(pitch); this.sp = Math.sin(pitch);
  }
  /** Intersect the ray through screen pixel (px, py) with the plane y = yg. Writes world x, z into o; returns camera depth or -1. */
  ground(px: number, py: number, yg: number, o: Float64Array): number {
    const u = (px - this.midX) / this.scale, v = -(py - this.midY) / this.scale;
    const D = this.camD, cp = this.cp, sp = this.sp;
    const den = (cp * v) / D + sp;
    if (Math.abs(den) < 1e-6) return -1;
    const Zc = (yg - this.cy - cp * v) / den;
    if (D + Zc < 0.3) return -1;
    const k = 1 + Zc / D;
    const Xc = u * k, Yc = v * k;
    const z1 = -sp * Yc + cp * Zc;
    o[0] = this.cyw * Xc - this.syw * z1 + this.cx;
    o[1] = this.syw * Xc + this.cyw * z1 + this.cz;
    return D + Zc;
  }
}
