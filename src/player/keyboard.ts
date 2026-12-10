export const FIRST_PITCH = 21; // A0
export const LAST_PITCH = 108; // C8
export const WHITE_KEY_COUNT = 52;
/** Black key width as a fraction of a white key. */
const BLACK_KEY_RATIO = 0.6;

export interface KeyRect {
  x: number;
  w: number;
  black: boolean;
}

export function isBlackKey(pitch: number): boolean {
  const pc = pitch % 12;
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
}

export function onKeyboard(pitch: number): boolean {
  return pitch >= FIRST_PITCH && pitch <= LAST_PITCH;
}

/**
 * Horizontal extent of each of the 88 keys across `width`, indexed by
 * `pitch - FIRST_PITCH`. White keys tile the width; a black key is centred on
 * the boundary between its two white neighbours.
 */
export function keyLayout(width: number): KeyRect[] {
  const whiteW = width / WHITE_KEY_COUNT;
  const blackW = whiteW * BLACK_KEY_RATIO;
  const keys: KeyRect[] = [];
  let whites = 0;
  for (let pitch = FIRST_PITCH; pitch <= LAST_PITCH; pitch++) {
    if (isBlackKey(pitch)) {
      keys.push({ x: whites * whiteW - blackW / 2, w: blackW, black: true });
    } else {
      keys.push({ x: whites * whiteW, w: whiteW, black: false });
      whites++;
    }
  }
  return keys;
}

/**
 * The key under a point `x` across the keyboard: a black key where `onBlacks`
 * (the point is no lower than the black keys reach) and one is there, else the
 * white key. Null off either end. `keys` is from keyLayout.
 */
export function pitchAt(keys: KeyRect[], x: number, onBlacks: boolean): number | null {
  const under = (black: boolean) => keys.findIndex((key) => key.black === black && x >= key.x && x < key.x + key.w);
  const black = onBlacks ? under(true) : -1;
  const key = black >= 0 ? black : under(false);
  return key < 0 ? null : FIRST_PITCH + key;
}
