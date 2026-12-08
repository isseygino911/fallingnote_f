/** Most sparks alive at once; a dense chord stops adding more past this. */
export const MAX_SPARKS = 400;
/** Sparks per second from each sounding note. */
const RATE = 40;
/** px/s² pulling sparks back down */
const GRAVITY = 900;
/** fraction of velocity kept per second */
const DRAG = 0.25;

export interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
}

/** Short-lived sparks thrown up where sounding notes meet the keyboard. */
export class Sparks {
  /** live sparks only; canvas coordinates, y grows downward */
  readonly items: Spark[] = [];
  private readonly random: () => number;

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  /** Spawns about RATE·dt sparks spread across [x, x + w] at height y. */
  emit(x: number, y: number, w: number, color: string, dt: number) {
    const count = Math.floor(RATE * dt + this.random());
    const r = this.random;
    for (let i = 0; i < count && this.items.length < MAX_SPARKS; i++) {
      const maxLife = 0.35 + r() * 0.5;
      this.items.push({
        x: x + r() * w,
        y,
        vx: (r() - 0.5) * 120,
        vy: -(180 + r() * 260),
        life: maxLife,
        maxLife,
        color,
      });
    }
  }

  step(dt: number) {
    if (dt <= 0) return;
    const keep = DRAG ** dt;
    const items = this.items;
    for (let i = items.length - 1; i >= 0; i--) {
      const s = items[i];
      s.life -= dt;
      if (s.life <= 0) {
        // swap-remove: order does not matter for drawing
        items[i] = items[items.length - 1];
        items.pop();
        continue;
      }
      s.vx *= keep;
      s.vy = s.vy * keep + GRAVITY * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
  }

  draw(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of this.items) {
      const fade = s.life / s.maxLife;
      ctx.globalAlpha = fade;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 0.6 + fade * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
