export const TAU = Math.PI * 2;

export type Point = [x: number, y: number, z: number];

/** Projects a point in space to the canvas: x, y, and its depth behind the screen. */
export type Camera = (x: number, y: number, z: number) => Point;

const FOCAL = 520;

/** A camera turned by rx (pitch) and ry (yaw), looking at a scene drawn `scale` times its size. */
export function camera(width: number, height: number, rx: number, ry: number, scale: number): Camera {
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  return (x, y, z) => {
    const x1 = x * cy + z * sy;
    const z1 = -x * sy + z * cy;
    const y1 = y * cx - z1 * sx;
    const z2 = y * sx + z1 * cx;
    const s = (FOCAL / (FOCAL + z2)) * scale;
    // a little above the middle: the readout sits under the scene
    return [width / 2 + x1 * s, height * 0.42 + y1 * s, z2];
  };
}

/** Strokes a polyline in space as hairline segments, fainter the further back they are. */
export function line(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  points: Point[],
  color: string,
  alpha: number,
  depth = 110,
) {
  ctx.strokeStyle = color;
  let a = cam(...points[0]);
  for (let i = 1; i < points.length; i++) {
    const b = cam(...points[i]);
    const near = 1 - ((a[2] + b[2]) / 2 + depth) / (2 * depth);
    ctx.globalAlpha = alpha * Math.max(0.12, Math.min(1, 0.25 + 0.85 * near));
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
    a = b;
  }
  ctx.globalAlpha = 1;
}

/** A flat circle of radius r at height y, as n segments; `from` and `to` cut an arc out of it. */
export const circle = (r: number, y: number, n = 120, from = 0, to = TAU): Point[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  });
