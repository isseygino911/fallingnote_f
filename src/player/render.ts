import { noteName, pitchClassName } from '../shared/key.ts';
import type { Note } from '../shared/types.ts';
import type { Voice } from './handColors.ts';
import { HAND_COLOR } from './handColors.ts';
import type { KeyRect } from './keyboard.ts';
import type { Sparks } from './sparks.ts';
import { FIRST_PITCH, WHITE_KEY_COUNT, isBlackKey, onKeyboard } from './keyboard.ts';
import { visibleRange } from './visible.ts';

/** Seconds of song visible above the keyboard. */
const LOOKAHEAD = 3;
/** How far down a white key a black key reaches. */
export const BLACK_KEY_HEIGHT = 0.62;

/** How tall the keyboard is drawn on a canvas `height` tall. */
export const keyboardHeight = (height: number) => Math.min(150, Math.max(64, height * 0.2));
/** shadow blur (px) around a falling note and around one at the keyboard */
const GLOW = { falling: 6, sounding: 16 };
/** height (px) of the light rising from a lit key */
const FLARE_HEIGHT = 48;

const COLOR = {
  background: '#0d0e12',
  octaveLine: 'rgba(255, 255, 255, 0.07)',
  hitLine: '#ece8df',
  /** text on a note or on a lit key */
  ink: '#1c1304',
  whiteKey: '#ece8df',
  whiteKeyLabel: '#5b574e',
  blackKey: '#17181d',
  blackKeyLabel: '#b4b4be',
};

const PITCH_CLASSES = Array.from({ length: 12 }, (_, pc) => pc);
const WHITE_NAMES = PITCH_CLASSES.filter((pc) => !isBlackKey(pc)).map(pitchClassName);
const BLACK_NAMES = PITCH_CLASSES.filter(isBlackKey).map(pitchClassName);

/** One line ("C#"), the accidental under the letter, or no label at all. */
type LabelMode = 'inline' | 'stacked' | 'none';

/**
 * How every one of `names` is written across `width`. Decided for the whole
 * set, so a keyboard never shows only the few names that happen to be narrow.
 */
function labelMode(ctx: CanvasRenderingContext2D, names: string[], width: number): LabelMode {
  const fits = (texts: string[]) => texts.every((text) => ctx.measureText(text).width + 2 <= width);
  if (fits(names)) return 'inline';
  return fits(names.flatMap((name) => [...name])) ? 'stacked' : 'none';
}

/** Draws `label` centred on `x` with its last line on `baseline`. */
function drawLabel(
  ctx: CanvasRenderingContext2D,
  label: string,
  mode: LabelMode,
  x: number,
  baseline: number,
  lineHeight: number,
) {
  const lines = mode === 'stacked' ? [...label] : [label];
  lines.forEach((line, i) => ctx.fillText(line, x, baseline - (lines.length - 1 - i) * lineHeight));
}

export interface Frame {
  width: number;
  height: number;
  /** from keyLayout(width) */
  keys: KeyRect[];
  notes: Note[];
  /** who plays each note, e.g. from assignHands(notes) */
  hands: Voice[];
  /** from longestNote(notes) */
  maxDuration: number;
  now: number;
  /** transposition in semitones */
  offset: number;
  /** write each falling note's name on it */
  showNames: boolean;
  /** thrown up by sounding notes; absent when motion is reduced */
  sparks?: Sparks;
  /** song seconds since the previous frame, 0 while paused */
  dt?: number;
}

export function drawFrame(ctx: CanvasRenderingContext2D, frame: Frame) {
  const { width, height, keys, notes, hands, now, offset, showNames, sparks, dt = 0 } = frame;
  const keysHeight = keyboardHeight(height);
  const fallHeight = height - keysHeight;
  const pxPerSecond = fallHeight / LOOKAHEAD;
  const whiteWidth = width / WHITE_KEY_COUNT;
  const fontSize = Math.min(14, Math.max(9, Math.round(whiteWidth * 0.55)));

  ctx.fillStyle = COLOR.background;
  ctx.fillRect(0, 0, width, height);
  ctx.font = `600 ${fontSize}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = COLOR.octaveLine;
  for (let i = 0; i < keys.length; i++) {
    if ((i + FIRST_PITCH) % 12 === 0) ctx.fillRect(Math.round(keys[i].x), 0, 1, fallHeight);
  }

  // every white key has the width of keys[0] (A0), every black key that of keys[1] (A#0)
  const whiteKeyW = keys[0].w;
  const blackKeyW = keys[1].w;
  const whiteInset = Math.max(1, whiteKeyW * 0.08);
  const none: LabelMode = 'none';
  const noteLabels = {
    white: showNames ? labelMode(ctx, WHITE_NAMES, whiteKeyW - whiteInset * 2) : none,
    black: showNames ? labelMode(ctx, BLACK_NAMES, blackKeyW) : none,
  };
  // every key is named, or none is: a keyboard too narrow for either set shows no names
  const keyLabels = {
    white: labelMode(ctx, WHITE_NAMES, whiteKeyW),
    black: labelMode(ctx, BLACK_NAMES, blackKeyW),
  };
  if (keyLabels.white === 'none' || keyLabels.black === 'none') keyLabels.white = keyLabels.black = none;

  const [start, end] = visibleRange(notes, now, now + LOOKAHEAD, frame.maxDuration);
  /** the hand sounding each key, if any */
  const lit = new Array<Voice | undefined>(keys.length);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, fallHeight);
  ctx.clip();
  // white-key notes first, so the narrower black-key notes sit on top of their neighbours
  for (const black of [false, true]) {
    for (let i = start; i < end; i++) {
      const note = notes[i];
      const pitch = note.p + offset;
      if (!onKeyboard(pitch) || note.t + note.d <= now) continue;
      const key = keys[pitch - FIRST_PITCH];
      if (key.black !== black) continue;

      const color = HAND_COLOR[hands[i]];
      const sounding = note.t <= now;
      if (sounding) lit[pitch - FIRST_PITCH] = hands[i];
      const inset = black ? 0 : whiteInset;
      const x = key.x + inset;
      const w = key.w - inset * 2;
      const bottom = fallHeight - (note.t - now) * pxPerSecond;
      const h = Math.max(3, note.d * pxPerSecond);

      if (black) ctx.fillStyle = sounding ? color.blackSounding : color.blackNote;
      else ctx.fillStyle = sounding ? color.sounding : color.note;
      ctx.shadowColor = color.note;
      ctx.shadowBlur = sounding ? GLOW.sounding : GLOW.falling;
      ctx.beginPath();
      ctx.roundRect(x, bottom - h, w, h, Math.min(4, w / 3));
      ctx.fill();
      ctx.shadowBlur = 0;
      if (sounding) sparks?.emit(x, fallHeight, w, color.sounding, dt);

      const mode = black ? noteLabels.black : noteLabels.white;
      const label = pitchClassName(pitch);
      const lines = mode === 'stacked' ? label.length : 1;
      if (mode !== 'none' && h >= lines * fontSize + 4) {
        ctx.fillStyle = black && !sounding ? color.blackNoteLabel : COLOR.ink;
        drawLabel(ctx, label, mode, x + w / 2, Math.min(bottom, fallHeight) - 3, fontSize);
      }
    }
  }

  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < keys.length; i++) {
    const hand = lit[i];
    if (!hand) continue;
    const flare = ctx.createLinearGradient(0, fallHeight, 0, fallHeight - FLARE_HEIGHT);
    flare.addColorStop(0, HAND_COLOR[hand].note);
    flare.addColorStop(1, 'transparent');
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = flare;
    ctx.fillRect(keys[i].x, fallHeight - FLARE_HEIGHT, keys[i].w, FLARE_HEIGHT);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  if (sparks) {
    sparks.step(dt);
    sparks.draw(ctx);
  }
  ctx.restore();

  for (const black of [false, true]) {
    const keyHeight = black ? keysHeight * BLACK_KEY_HEIGHT : keysHeight;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (key.black !== black) continue;
      const hand = lit[i];
      if (hand) {
        // lit from above: the sounding tint where the note lands, the key's own shade below
        const color = HAND_COLOR[hand];
        const fill = ctx.createLinearGradient(0, fallHeight, 0, fallHeight + keyHeight);
        fill.addColorStop(0, color.sounding);
        fill.addColorStop(1, black ? color.blackSounding : color.note);
        ctx.fillStyle = fill;
      } else ctx.fillStyle = black ? COLOR.blackKey : COLOR.whiteKey;
      // half-pixel gap on each side separates neighbouring white keys
      const gap = black ? 0 : 0.5;
      ctx.beginPath();
      ctx.roundRect(key.x + gap, fallHeight, key.w - gap * 2, keyHeight, [0, 0, 3, 3]);
      ctx.fill();

      const mode = black ? keyLabels.black : keyLabels.white;
      if (mode === 'none') continue;
      const pitch = i + FIRST_PITCH;
      // each C carries its octave where there is room
      const octaveName = pitch % 12 === 0 ? noteName(pitch) : null;
      const label =
        octaveName && ctx.measureText(octaveName).width + 2 <= key.w ? octaveName : pitchClassName(pitch);
      if (hand) ctx.fillStyle = COLOR.ink;
      else ctx.fillStyle = black ? COLOR.blackKeyLabel : COLOR.whiteKeyLabel;
      drawLabel(ctx, label, mode, key.x + key.w / 2, fallHeight + keyHeight - 6, fontSize);
    }
  }

  ctx.fillStyle = COLOR.hitLine;
  ctx.fillRect(0, fallHeight - 1, width, 2);
}
