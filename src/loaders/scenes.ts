import type { Point } from './wire3d.ts';
import { TAU, camera, circle, line } from './wire3d.ts';

export interface Frame {
  width: number;
  height: number;
  /** seconds of movement so far */
  time: number;
  /** fraction of the job done, 0..1 */
  progress: number;
  /** canvas pixels per scene unit */
  scale: number;
  gold: string;
  ivory: string;
}

export type Scene = (ctx: CanvasRenderingContext2D, frame: Frame) => void;

/** A glass keyboard sways while a wave of keys presses down; the keys turn gold from the left. */
export const keyboard: Scene = (ctx, { width, height, time, progress, scale, gold, ivory }) => {
  const cam = camera(width, height, 0.62, Math.sin(time * 0.45) * 0.42, scale * 0.95);
  const count = 14;
  const keyWidth = 15;
  const gap = 1.6;
  const left = -(count * (keyWidth + gap)) / 2;
  const lit = progress * count;
  const wave = ((time * 6) % (count + 6)) - 3;
  const box = (xa: number, xb: number, ya: number, yb: number, za: number, zb: number, on: boolean, off: number) => {
    const top: Point[] = [[xa, ya, za], [xb, ya, za], [xb, ya, zb], [xa, ya, zb]];
    const bottom = top.map(([x, , z]): Point => [x, yb, z]);
    const color = on ? gold : ivory;
    const alpha = on ? 0.95 : off;
    line(ctx, cam, [...top, top[0]], color, alpha, 90);
    line(ctx, cam, [...bottom, bottom[0]], color, alpha, 90);
    for (let i = 0; i < 4; i++) line(ctx, cam, [top[i], bottom[i]], color, alpha, 90);
  };
  for (let i = 0; i < count; i++) {
    const press = Math.max(0, 1 - Math.abs(i - wave)) * 2.6;
    const x = left + i * (keyWidth + gap);
    box(x, x + keyWidth, press, press - 6, -44, 44, i < lit, 0.32);
  }
  for (let i = 0; i < count - 1; i++) {
    // no black key between E and F, or between B and C
    if (i % 7 === 2 || i % 7 === 6) continue;
    const press = Math.max(0, 1 - Math.abs(i + 0.5 - wave)) * 2;
    const x = left + (i + 1) * (keyWidth + gap) - gap / 2;
    box(x - 4.5, x + 4.5, press - 6, press - 13, 0, 44, i + 1 < lit, 0.5);
  }
};

/** the staff step of each note on the ring, 0 being the middle line */
const STEPS = [2, 0, -1, -3, -2, 1, 3, 0, -4, -1, 2, 4, 1, -2, 0, 3, -3, 1];

/** The five staff lines wrap into a turning ring, and notes are written onto it one by one. */
export const staffRing: Scene = (ctx, { width, height, time, progress, scale, gold, ivory }) => {
  const cam = camera(width, height, 0.38, time * 0.32, scale);
  const radius = 96;
  for (let l = -2; l <= 2; l++) line(ctx, cam, circle(radius, l * 8, 160), ivory, 0.42);
  const lit = Math.floor(progress * STEPS.length);
  STEPS.forEach((step, i) => {
    const angle = (i / STEPS.length) * TAU;
    const y = step * 4;
    /** A point on the ring's surface: u along it from the note, v down from it. */
    const at = (u: number, v: number): Point => [
      Math.cos(angle) * radius - Math.sin(angle) * u,
      y + v,
      Math.sin(angle) * radius + Math.cos(angle) * u,
    ];
    if (i < lit) {
      const head = Array.from({ length: 25 }, (_, j) => {
        const a = (j / 24) * TAU;
        const u = Math.cos(a) * 5.4;
        const v = Math.sin(a) * 3.6;
        return at(u * 0.94 - v * 0.34, v * 0.94 + u * 0.34);
      });
      line(ctx, cam, head, gold, 1, radius);
      // stems go up from the lower half of the staff and down from the upper half
      line(ctx, cam, y > 0 ? [at(5, -1), at(5, -27)] : [at(-5, 1), at(-5, 27)], gold, 0.9, radius);
    } else if (i === lit) {
      // the note being written, as a blinking cross
      const glow = 0.4 + 0.4 * Math.sin(time * 8);
      line(ctx, cam, [at(-3, 0), at(3, 0)], gold, glow, radius);
      line(ctx, cam, [at(0, -3), at(0, 3)], gold, glow, radius);
    }
  });
};
