/** What the keyboard and each piano track can play as. */
export const SOUNDS = [
  'piano',
  'steinway',
  'epiano',
  'guitar',
  'ebass',
  'bass',
  'violin',
  'strings',
  'mellotron',
  'pad',
  'lead',
] as const;

export type Sound = (typeof SOUNDS)[number];

export const SOUND_LABELS: Record<Sound, string> = {
  piano: 'Piano',
  steinway: 'Steinway grand',
  epiano: 'Electric piano',
  guitar: 'Guitar',
  ebass: 'Electric bass',
  pad: 'Synth pad',
  lead: 'Synth lead',
  violin: 'Violin',
  strings: 'Strings',
  mellotron: 'Mellotron violins',
  bass: 'Double bass',
};

export const isSound = (value: unknown): value is Sound => SOUNDS.includes(value as Sound);
