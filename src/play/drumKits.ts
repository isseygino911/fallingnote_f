/**
 * The drum machines smplr plays, each with the sounds it holds. The sound
 * names are what smplr's DrumMachine starts: a sample name, or for the TR-808
 * the group its variations share.
 */
export const KITS = {
  'TR-808': [
    'kick', 'snare', 'hihat-close', 'hihat-open', 'clap', 'rimshot', 'tom-low', 'mid-tom', 'tom-hi',
    'cymbal', 'cowbell', 'clave', 'maraca', 'conga-low', 'conga-mid', 'conga-hi',
  ],
  'Casio-RZ1': [
    'kick', 'snare', 'hihat-closed', 'hihat-open', 'clap', 'tom-3', 'tom-2', 'tom-1', 'crash', 'ride',
    'cowbell', 'clave',
  ],
  'LM-2': [
    'kick', 'kick-alt', 'snare-l', 'snare-m', 'snare-h', 'hhclosed', 'hhclosed-short', 'hhclosed-long', 'hhopen',
    'clap', 'stick-l', 'stick-m', 'stick-h', 'tom-ll', 'tom-l', 'tom-m', 'tom-h', 'tom-hh', 'crash', 'ride',
    'cowbell', 'tambourine', 'cabasa', 'conga-lll', 'conga-ll', 'conga-l', 'conga-m', 'conga-h', 'conga-hh',
  ],
  'MFB-512': ['kick', 'snare', 'hihat-closed', 'hihat-open', 'clap', 'tom-low', 'tom-mid', 'tom-hi', 'cymbal'],
  'Roland CR-8000': [
    'kick', 'snare', 'hihat-closed', 'hihat-open', 'clap', 'rimshot', 'tom-low', 'tom-high', 'cymball',
    'cowbell', 'clave', 'conga-low', 'conga-high',
  ],
} as const satisfies Record<string, readonly string[]>;

export type Kit = keyof typeof KITS;
export const KIT_NAMES = Object.keys(KITS) as Kit[];
export const PAD_COUNT = 8;

/** Each kit's sounds for the pads in order: kick, snare, closed hat, open hat, clap, low tom, high tom, crash. */
const KIT_PADS: Record<Kit, string[]> = {
  'TR-808': ['kick', 'snare', 'hihat-close', 'hihat-open', 'clap', 'tom-low', 'tom-hi', 'cymbal'],
  'Casio-RZ1': ['kick', 'snare', 'hihat-closed', 'hihat-open', 'clap', 'tom-3', 'tom-1', 'crash'],
  'LM-2': ['kick', 'snare-m', 'hhclosed', 'hhopen', 'clap', 'tom-l', 'tom-h', 'crash'],
  'MFB-512': ['kick', 'snare', 'hihat-closed', 'hihat-open', 'clap', 'tom-low', 'tom-hi', 'cymbal'],
  'Roland CR-8000': ['kick', 'snare', 'hihat-closed', 'hihat-open', 'clap', 'tom-low', 'tom-high', 'cymball'],
};

/** The sound a pad plays. */
export interface PadSound {
  kit: Kit;
  sound: string;
}

/** A kit's sounds on all eight pads. */
export const kitPads = (kit: Kit): PadSound[] => KIT_PADS[kit].map((sound) => ({ kit, sound }));

export const isPadSound = (value: unknown): value is PadSound => {
  const pad = value as PadSound;
  return (
    typeof pad === 'object' && pad !== null && Object.hasOwn(KITS, pad.kit) && (KITS[pad.kit] as readonly string[]).includes(pad.sound)
  );
};

const SPELLED: Record<string, string> = {
  hh: 'hi-hat',
  hihat: 'hi-hat',
  close: 'closed',
  cymball: 'cymbal',
  l: 'low',
  ll: 'lower',
  lll: 'lowest',
  m: 'mid',
  h: 'high',
  hi: 'high',
  alt: '2',
};

/** "hihat-close" → "Hi-hat closed", "tom-ll" → "Tom lower", "hhopen" → "Hi-hat open". */
export function soundLabel(sound: string): string {
  const words = sound
    .replace(/^hh(?=[a-z])/, 'hh-')
    .split('-')
    .map((word, i) => (i > 0 && word === 'hh' ? 'higher' : (SPELLED[word] ?? word)));
  const text = words.join(' ');
  return text[0].toUpperCase() + text.slice(1);
}
