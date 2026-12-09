/** What the keyboard and each piano track can play as. */
export const SOUNDS = ['piano', 'violin', 'strings', 'mellotron', 'bass'] as const;

export type Sound = (typeof SOUNDS)[number];

export const SOUND_LABELS: Record<Sound, string> = {
  piano: 'Piano',
  violin: 'Violin',
  strings: 'Strings',
  mellotron: 'Mellotron violins',
  bass: 'Double bass',
};

export const isSound = (value: unknown): value is Sound => SOUNDS.includes(value as Sound);
