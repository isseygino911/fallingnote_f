import type { Direction, Key } from './key.ts';
import { transposeInterval } from './key.ts';
import type { Clef } from './musicxml.ts';
import { keyFromMusicXml, partsOf, withClefs, withParts, withTitle } from './musicxml.ts';

/** What the transposer was last set to for a sheet. */
export interface TransposeSettings {
  title: string;
  /** the key the sheet is written in, when the one read from it was corrected */
  from?: Key;
  to: Key;
  direction: Direction;
  octaves: number;
  /** ids of the parts that are shown */
  shown: string[];
  /** only the staves moved to another clef than the one they were written in: `clefs[part id][staff]` */
  clefs: Record<string, (Clef | undefined)[]>;
}

/** The settings a sheet starts with: its own key, every part, the clefs as written. */
export function initialSettings(musicXml: string, title: string): TransposeSettings {
  return {
    title,
    to: keyFromMusicXml(musicXml),
    direction: 'nearest',
    octaves: 0,
    shown: partsOf(musicXml).map((part) => part.id),
    clefs: {},
  };
}

/** The key the settings transpose from. */
export const fromKey = (musicXml: string, settings: TransposeSettings): Key =>
  settings.from ?? keyFromMusicXml(musicXml);

/** The sheet with only the shown parts, in their chosen clefs, still under the title it came with. */
export const arrangeParts = (musicXml: string, shown: string[], clefs: TransposeSettings['clefs']): string =>
  withClefs(withParts(musicXml, new Set(shown)), clefs);

/**
 * The sheet as the settings arrange it: the MusicXML with its parts, clefs and title, the interval
 * Verovio transposes it by, and the name its downloads get. `arranged` is what `arrangeParts` gave,
 * for a caller that kept it.
 */
export function arrange(
  musicXml: string,
  settings: TransposeSettings,
  arranged = arrangeParts(musicXml, settings.shown, settings.clefs),
): { source: string; interval: string; fileTitle: string } {
  return {
    source: withTitle(arranged, settings.title),
    interval: transposeInterval(fromKey(musicXml, settings), settings.to, settings.direction, settings.octaves),
    fileTitle: settings.title || 'sheet',
  };
}
