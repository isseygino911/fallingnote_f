import { describe, expect, it } from 'vitest';
import type { TimeSignature } from './loops.ts';
import {
  addNote,
  barLength,
  beatLength,
  changeNotes,
  clearSheet,
  clearSpan,
  copyNotes,
  isBlack,
  nextId,
  nextTakeStart,
  pasteClip,
  placeNote,
  removeNote,
  removeNotes,
  setLength,
  setPitch,
  setStart,
  sheetEnd,
  staffOf,
  tie,
  tieTarget,
  toggledDot,
  toggleFlat,
  untie,
  type Clip,
  type Sheet,
  type SheetNote,
} from './sheet.ts';

function note(id: string, pitch: number, start: number, length: number, flat?: true): SheetNote {
  return flat ? { id, pitch, start, length, flat } : { id, pitch, start, length };
}

function sheetOf(notes: SheetNote[], signature: TimeSignature = '4/4'): Sheet {
  return { bpm: 100, signature, notes };
}

const ids = (sheet: Sheet) => sheet.notes.map((n) => n.id);

const up = (semitones: number) => (n: SheetNote) => ({ ...n, pitch: n.pitch + semitones });

describe('staffOf and isBlack', () => {
  it('puts middle C on the treble staff and the B below it on the bass', () => {
    expect(staffOf(60)).toBe(1);
    expect(staffOf(59)).toBe(2);
  });

  it('tells black keys from white', () => {
    expect([61, 63, 66, 68, 70].every(isBlack)).toBe(true);
    expect([60, 62, 64, 65, 67, 69, 71].some(isBlack)).toBe(false);
  });
});

describe('barLength and beatLength', () => {
  it.each([
    ['2/4', 8, 4],
    ['3/4', 12, 4],
    ['4/4', 16, 4],
    ['6/8', 12, 6],
  ] as const)('sizes %s as a bar of %i and a beat of %i', (signature, bar, beat) => {
    expect(barLength(signature)).toBe(bar);
    expect(beatLength(signature)).toBe(beat);
  });
});

describe('sheetEnd and nextTakeStart', () => {
  it('is 0 for an empty sheet', () => {
    expect(sheetEnd(sheetOf([]))).toBe(0);
    expect(nextTakeStart(sheetOf([]))).toBe(0);
  });

  it('ends where the last-ending note ends', () => {
    expect(sheetEnd(sheetOf([note('n1', 60, 0, 12), note('n2', 62, 4, 4)]))).toBe(12);
  });

  it('starts the next take on the bar line after the bar the sheet ends in', () => {
    expect(nextTakeStart(sheetOf([note('n1', 60, 16, 4)]))).toBe(32);
  });

  it('starts the next take on the bar line a sheet ends exactly on', () => {
    expect(nextTakeStart(sheetOf([note('n1', 60, 12, 4)]))).toBe(16);
  });
});

describe('nextId', () => {
  it('is n1 for an empty sheet', () => {
    expect(nextId(sheetOf([]))).toBe('n1');
  });

  it('is one past the highest id in use', () => {
    expect(nextId(sheetOf([note('n3', 60, 0, 4), note('n1', 62, 4, 4)]))).toBe('n4');
  });
});

describe('addNote', () => {
  it('adds the note under a new id and returns it', () => {
    const { sheet, id } = addNote(sheetOf([note('n1', 60, 0, 4)]), { pitch: 64, start: 4, length: 4 });
    expect(id).toBe('n2');
    expect(sheet.notes).toEqual([note('n1', 60, 0, 4), note('n2', 64, 4, 4)]);
  });

  it('leaves the sheet it was given alone', () => {
    const before = sheetOf([note('n1', 60, 8, 4)]);
    const { sheet } = addNote(before, { pitch: 62, start: 0, length: 4 });
    expect(before.notes).toEqual([note('n1', 60, 8, 4)]);
    expect(ids(sheet)).toEqual(['n2', 'n1']);
  });
});

describe('changeNotes', () => {
  const three = sheetOf([note('n1', 60, 0, 4), note('n2', 64, 4, 4), note('n3', 67, 8, 4)]);

  it('changes only the listed notes', () => {
    expect(changeNotes(three, ['n1', 'n3'], up(2)).notes).toEqual([
      note('n1', 62, 0, 4),
      note('n2', 64, 4, 4),
      note('n3', 69, 8, 4),
    ]);
  });

  it('sorts the notes again by start, then pitch', () => {
    const moved = changeNotes(three, ['n1', 'n2'], (n) => ({ ...n, start: n.start + 8 }));
    expect(ids(moved)).toEqual(['n1', 'n3', 'n2']);
  });

  it('ignores ids that are not on the sheet', () => {
    expect(changeNotes(three, ['n9'], up(2)).notes).toEqual(three.notes);
    expect(changeNotes(three, ['n2', 'n9'], up(1)).notes).toEqual([
      note('n1', 60, 0, 4),
      note('n2', 65, 4, 4),
      note('n3', 67, 8, 4),
    ]);
  });

  it('keeps the changed pitches on the keyboard', () => {
    expect(changeNotes(three, ['n1', 'n2'], up(100)).notes.map((n) => n.pitch)).toEqual([108, 108, 67]);
  });
});

describe('removeNote', () => {
  it('drops the note with that id', () => {
    const sheet = sheetOf([note('n1', 60, 0, 4), note('n2', 62, 4, 4)]);
    expect(ids(removeNote(sheet, 'n1'))).toEqual(['n2']);
  });
});

describe('removeNotes', () => {
  const three = sheetOf([note('n1', 60, 0, 4), note('n2', 62, 4, 4), note('n3', 64, 8, 4)]);

  it('drops every listed note and keeps the rest', () => {
    expect(ids(removeNotes(three, ['n1', 'n3']))).toEqual(['n2']);
  });

  it('ignores ids that are not on the sheet', () => {
    expect(ids(removeNotes(three, ['n2', 'n9']))).toEqual(['n1', 'n3']);
    expect(removeNotes(three, ['n9']).notes).toEqual(three.notes);
  });

  it('leaves the sheet it was given alone', () => {
    removeNotes(three, ['n1']);
    expect(ids(three)).toEqual(['n1', 'n2', 'n3']);
  });
});

describe('setPitch', () => {
  it('moves the note to the pitch', () => {
    expect(setPitch(sheetOf([note('n1', 60, 0, 4)]), 'n1', 67).notes[0].pitch).toBe(67);
  });

  it('keeps the pitch on the keyboard', () => {
    const sheet = sheetOf([note('n1', 60, 0, 4)]);
    expect(setPitch(sheet, 'n1', 200).notes[0].pitch).toBe(108);
    expect(setPitch(sheet, 'n1', 5).notes[0].pitch).toBe(21);
  });
});

describe('setStart', () => {
  it('does not start a note before the first bar', () => {
    expect(setStart(sheetOf([note('n1', 60, 4, 4)]), 'n1', -5).notes[0].start).toBe(0);
  });

  it('sorts the notes again by start', () => {
    const sheet = sheetOf([note('n1', 60, 0, 4), note('n2', 62, 4, 4)]);
    expect(ids(setStart(sheet, 'n1', 8))).toEqual(['n2', 'n1']);
  });
});

describe('setLength', () => {
  it('sets the length, never below a sixteenth', () => {
    const sheet = sheetOf([note('n1', 60, 0, 4)]);
    expect(setLength(sheet, 'n1', 8).notes[0].length).toBe(8);
    expect(setLength(sheet, 'n1', 0).notes[0].length).toBe(1);
  });
});

describe('tidying through edits', () => {
  it('cuts a note short where the same key is struck again', () => {
    const sheet = sheetOf([note('n1', 60, 0, 8), note('n2', 60, 10, 4)]);
    const edited = setStart(sheet, 'n2', 4);
    expect(edited.notes).toEqual([note('n1', 60, 0, 4), note('n2', 60, 4, 4)]);
  });

  it('does not cut a note on a different key', () => {
    const sheet = sheetOf([note('n1', 60, 0, 8), note('n2', 62, 10, 4)]);
    expect(setStart(sheet, 'n2', 4).notes[0].length).toBe(8);
  });

  it('drops a second strike of the same key at the same start', () => {
    const sheet = sheetOf([note('n1', 60, 0, 4), note('n2', 62, 0, 4)]);
    expect(ids(setPitch(sheet, 'n2', 60))).toEqual(['n1']);
  });

  it('drops the flat when the pitch becomes a white key', () => {
    const sheet = sheetOf([note('n1', 61, 0, 4, true)]);
    expect(setPitch(sheet, 'n1', 62).notes[0]).toEqual(note('n1', 62, 0, 4));
  });

  it('keeps the flat when the pitch is still a black key', () => {
    const sheet = sheetOf([note('n1', 61, 0, 4, true)]);
    expect(setPitch(sheet, 'n1', 63).notes[0]).toEqual(note('n1', 63, 0, 4, true));
  });
});

describe('toggledDot', () => {
  it.each([
    [2, 3],
    [3, 2],
    [4, 6],
    [6, 4],
    [8, 12],
    [12, 8],
  ])('turns %i into %i', (length, toggled) => {
    expect(toggledDot(length)).toBe(toggled);
  });

  it('has no dotted form of a sixteenth or a whole', () => {
    expect(toggledDot(1)).toBeNull();
    expect(toggledDot(16)).toBeNull();
  });
});

describe('toggleFlat', () => {
  it('spells a black key as a flat, and back as a sharp', () => {
    const flat = toggleFlat(sheetOf([note('n1', 61, 0, 4)]), 'n1');
    expect(flat.notes[0].flat).toBe(true);
    expect(toggleFlat(flat, 'n1').notes[0].flat).toBeFalsy();
  });

  it('does nothing to a white key', () => {
    expect(toggleFlat(sheetOf([note('n1', 60, 0, 4)]), 'n1').notes[0].flat).toBeUndefined();
  });
});

describe('tieTarget and tie', () => {
  const adjacent = sheetOf([note('n1', 60, 0, 4), note('n2', 60, 4, 8), note('n3', 64, 12, 4)]);

  it('finds the same key starting just as the note ends', () => {
    expect(tieTarget(adjacent, 'n1')?.id).toBe('n2');
  });

  it('finds nothing for another key, a gap, or an unknown id', () => {
    expect(tieTarget(adjacent, 'n2')).toBeUndefined();
    expect(tieTarget(sheetOf([note('n1', 60, 0, 4), note('n2', 60, 8, 4)]), 'n1')).toBeUndefined();
    expect(tieTarget(adjacent, 'n9')).toBeUndefined();
  });

  it('merges the note with the one it is tied to', () => {
    const tied = tie(adjacent, 'n1');
    expect(tied.notes).toEqual([note('n1', 60, 0, 12), note('n3', 64, 12, 4)]);
  });

  it('changes nothing when there is nothing to tie to', () => {
    expect(tie(adjacent, 'n3')).toBe(adjacent);
  });
});

describe('untie', () => {
  const long = sheetOf([note('n1', 60, 0, 8)]);

  it('splits a note in two at an inner sixteenth, the second part with a new id', () => {
    expect(untie(long, 'n1', 3).notes).toEqual([note('n1', 60, 0, 3), note('n2', 60, 3, 5)]);
  });

  it.each([0, 8, 12])('changes nothing at sixteenth %i, which is at or outside the ends', (at) => {
    expect(untie(long, 'n1', at)).toBe(long);
  });
});

describe('clearSheet', () => {
  it('removes every note but keeps the tempo and signature', () => {
    const cleared = clearSheet({ bpm: 77, signature: '6/8', notes: [note('n1', 60, 0, 4)] });
    expect(cleared).toEqual({ bpm: 77, signature: '6/8', notes: [] });
  });
});

describe('clearSpan', () => {
  it('cuts a note that starts before the span to end where the span starts', () => {
    const cleared = clearSpan(sheetOf([note('n1', 60, 0, 8)]), 1, 4, 8);
    expect(cleared.notes).toEqual([note('n1', 60, 0, 4)]);
  });

  it('removes a note wholly inside the span', () => {
    expect(clearSpan(sheetOf([note('n1', 60, 4, 4)]), 1, 4, 8).notes).toEqual([]);
    expect(clearSpan(sheetOf([note('n1', 60, 5, 2)]), 1, 4, 8).notes).toEqual([]);
  });

  it('moves a note that starts inside the span and runs past it to start at the span end', () => {
    const cleared = clearSpan(sheetOf([note('n1', 60, 4, 8)]), 1, 2, 8);
    expect(cleared.notes).toEqual([note('n1', 60, 8, 4)]);
  });

  it('cuts a note spanning the whole span and gives its tail a new id', () => {
    const cleared = clearSpan(sheetOf([note('n1', 60, 0, 16)]), 1, 4, 8);
    expect(cleared.notes).toEqual([note('n1', 60, 0, 4), note('n2', 60, 8, 8)]);
  });

  it('gives the tail an id no note of the sheet has', () => {
    const cleared = clearSpan(sheetOf([note('n1', 60, 0, 16), note('n7', 40, 0, 4)]), 1, 4, 8);
    expect(cleared.notes.find((n) => n.start === 8)?.id).toBe('n8');
    expect(new Set(ids(cleared)).size).toBe(cleared.notes.length);
  });

  it('gives every tail of several spanning notes its own id', () => {
    const cleared = clearSpan(sheetOf([note('n1', 60, 0, 16), note('n2', 64, 0, 16)]), 1, 4, 8);
    expect(cleared.notes).toHaveLength(4);
    expect(new Set(ids(cleared)).size).toBe(4);
  });

  it('leaves the other staff and notes outside the span untouched', () => {
    const bass = note('n1', 48, 0, 16);
    const before = note('n2', 60, 0, 4);
    const after = note('n3', 62, 8, 4);
    const cleared = clearSpan(sheetOf([bass, before, after]), 1, 4, 8);
    expect(cleared.notes).toEqual([bass, before, after]);
  });

  it('clears the bass staff the same way and leaves the treble alone', () => {
    const treble = note('n1', 60, 0, 16);
    const cleared = clearSpan(sheetOf([treble, note('n2', 48, 0, 16)]), 2, 4, 8);
    expect(cleared.notes).toEqual([note('n2', 48, 0, 4), treble, note('n3', 48, 8, 8)].sort((a, b) => a.start - b.start || a.pitch - b.pitch));
  });

  it('keeps the notes sorted by start, then pitch', () => {
    const cleared = clearSpan(sheetOf([note('n1', 60, 0, 16), note('n2', 62, 10, 2), note('n3', 59, 8, 2)]), 1, 4, 8);
    const keys = cleared.notes.map((n) => [n.start, n.pitch]);
    expect(keys).toEqual([...keys].sort((a, b) => a[0] - b[0] || a[1] - b[1]));
  });

  it('leaves the sheet it was given alone', () => {
    const before = sheetOf([note('n1', 60, 0, 16)]);
    clearSpan(before, 1, 4, 8);
    expect(before.notes).toEqual([note('n1', 60, 0, 16)]);
  });
});

describe('placeNote', () => {
  it('adds the note to an empty sheet', () => {
    const { sheet, id } = placeNote(sheetOf([]), { pitch: 60, start: 0, length: 4 });
    expect(id).toBe('n1');
    expect(sheet.notes).toEqual([note('n1', 60, 0, 4)]);
  });

  it('adds a chord note where a note of the same staff starts at the same time, leaving that note alone', () => {
    const { sheet, id } = placeNote(sheetOf([note('n1', 60, 0, 8)]), { pitch: 64, start: 0, length: 4 });
    expect(id).toBe('n2');
    expect(sheet.notes).toEqual([note('n1', 60, 0, 8), note('n2', 64, 0, 4)]);
  });

  it('sets the length of the note of the same pitch and start, and returns its id', () => {
    const { sheet, id } = placeNote(sheetOf([note('n1', 60, 0, 8), note('n2', 64, 0, 8)]), {
      pitch: 64,
      start: 0,
      length: 2,
    });
    expect(id).toBe('n2');
    expect(sheet.notes).toEqual([note('n1', 60, 0, 8), note('n2', 64, 0, 2)]);
  });

  describe('elsewhere', () => {
    const bass = note('n3', 48, 0, 16);
    const placed = placeNote(sheetOf([note('n1', 60, 0, 8), note('n2', 62, 8, 4), bass]), {
      pitch: 64,
      start: 4,
      length: 8,
    });

    it('replaces what its staff sounds for its length', () => {
      expect(placed.sheet.notes.filter((n) => staffOf(n.pitch) === 1)).toEqual([
        note('n1', 60, 0, 4),
        { id: placed.id, pitch: 64, start: 4, length: 8 },
      ]);
    });

    it('leaves the other staff alone', () => {
      expect(placed.sheet.notes).toContainEqual(bass);
    });

    it('returns the id of the new note', () => {
      expect(placed.sheet.notes.filter((n) => n.id === placed.id)).toHaveLength(1);
    });
  });
});

describe('copyNotes', () => {
  const sheet = sheetOf([note('n1', 60, 4, 4), note('n2', 62, 10, 2), note('n3', 64, 20, 4)]);

  it('is null when none of the ids is on the sheet', () => {
    expect(copyNotes(sheet, ['n9'])).toBeNull();
    expect(copyNotes(sheet, [])).toBeNull();
  });

  it('counts starts from the earliest copied note, and ignores notes not listed', () => {
    expect(copyNotes(sheet, ['n2', 'n1'])?.notes).toEqual([
      { pitch: 60, start: 0, length: 4 },
      { pitch: 62, start: 6, length: 2 },
    ]);
  });

  it('spans from the first start to the last end', () => {
    expect(copyNotes(sheet, ['n1', 'n2'])?.span).toBe(8);
  });

  it('spans to the latest end even when an earlier-starting note is longer', () => {
    expect(copyNotes(sheetOf([note('n1', 60, 0, 16), note('n2', 62, 4, 2)]), ['n1', 'n2'])?.span).toBe(16);
  });

  it('strips the ids', () => {
    expect(copyNotes(sheet, ['n1', 'n3'])?.notes.some((n) => 'id' in n)).toBe(false);
  });

  it('keeps the flat', () => {
    expect(copyNotes(sheetOf([note('n1', 61, 4, 4, true)]), ['n1'])?.notes).toEqual([
      { pitch: 61, start: 0, length: 4, flat: true },
    ]);
  });

  it('keeps the notes of a chord at the same relative start', () => {
    const chord = sheetOf([note('n1', 60, 4, 4), note('n2', 64, 4, 2), note('n3', 67, 4, 4)]);
    const clip = copyNotes(chord, ['n1', 'n2', 'n3']);
    expect(clip?.notes.map((n) => n.start)).toEqual([0, 0, 0]);
    expect(clip?.span).toBe(4);
  });

  it('leads by how far into its bar the first copied note started', () => {
    const late = sheetOf([note('n1', 60, 20, 2), note('n2', 62, 22, 2)]);
    expect(copyNotes(late, ['n1', 'n2'])?.lead).toBe(4);
    expect(copyNotes(sheetOf([note('n1', 60, 0, 4)]), ['n1'])?.lead).toBe(0);
  });
});

describe('pasteClip', () => {
  const clip: Clip = {
    span: 8,
    lead: 0,
    notes: [
      { pitch: 60, start: 0, length: 4 },
      { pitch: 62, start: 4, length: 4 },
    ],
  };
  const pitchesAndStarts = (sheet: Sheet) => sheet.notes.map((n) => [n.pitch, n.start]);

  it('puts every clip note on the sheet at the position plus its start', () => {
    const { sheet } = pasteClip(sheetOf([]), clip, 16);
    expect(pitchesAndStarts(sheet)).toEqual([
      [60, 16],
      [62, 20],
    ]);
    expect(sheet.notes.map((n) => n.length)).toEqual([4, 4]);
  });

  it('ignores the clip lead when placing', () => {
    const { sheet } = pasteClip(sheetOf([]), { ...clip, lead: 4 }, 16);
    expect(pitchesAndStarts(sheet)).toEqual([
      [60, 16],
      [62, 20],
    ]);
  });

  it('returns the ids of the new notes, unique and all on the result', () => {
    const { sheet, ids: pasted } = pasteClip(sheetOf([note('n1', 72, 0, 4)]), clip, 8);
    expect(pasted).toHaveLength(2);
    expect(new Set(pasted).size).toBe(2);
    expect(pasted).not.toContain('n1');
    expect(pasted.every((id) => ids(sheet).includes(id))).toBe(true);
    expect(sheet.notes).toHaveLength(3);
  });

  it('keeps the flat of a clip note', () => {
    const { sheet } = pasteClip(sheetOf([]), { span: 4, lead: 0, notes: [{ pitch: 61, start: 0, length: 4, flat: true }] }, 0);
    expect(sheet.notes[0].flat).toBe(true);
  });

  it('cuts a note of the clip’s staff that runs into the pasted span', () => {
    const { sheet, ids: pasted } = pasteClip(sheetOf([note('n1', 65, 0, 8)]), clip, 4);
    expect(sheet.notes).toEqual([
      note('n1', 65, 0, 4),
      { id: pasted[0], pitch: 60, start: 4, length: 4 },
      { id: pasted[1], pitch: 62, start: 8, length: 4 },
    ]);
  });

  it('removes a note of the clip’s staff that lies inside the pasted span', () => {
    const { sheet, ids: pasted } = pasteClip(sheetOf([note('n1', 65, 6, 2)]), clip, 4);
    expect(ids(sheet)).toEqual(pasted);
  });

  it('leaves a staff the clip has no notes on untouched', () => {
    const bass = note('n1', 48, 0, 16);
    const { sheet } = pasteClip(sheetOf([bass]), clip, 4);
    expect(sheet.notes).toContainEqual(bass);
  });

  it('clears both staves when the clip has notes on both', () => {
    const both: Clip = { span: 4, lead: 0, notes: [{ pitch: 60, start: 0, length: 4 }, { pitch: 48, start: 0, length: 4 }] };
    const { sheet, ids: pasted } = pasteClip(sheetOf([note('n1', 65, 0, 8), note('n2', 50, 0, 8)]), both, 0);
    expect(sheet.notes.filter((n) => !pasted.includes(n.id)).map((n) => [n.pitch, n.start, n.length])).toEqual([
      [50, 4, 4],
      [65, 4, 4],
    ]);
  });

  it('gives two copies when pasted twice at successive positions', () => {
    const first = pasteClip(sheetOf([]), clip, 0);
    const second = pasteClip(first.sheet, clip, clip.span);
    expect(pitchesAndStarts(second.sheet)).toEqual([
      [60, 0],
      [62, 4],
      [60, 8],
      [62, 12],
    ]);
    expect(new Set(ids(second.sheet)).size).toBe(4);
  });

  it('leaves the sheet it was given alone', () => {
    const before = sheetOf([note('n1', 65, 0, 8)]);
    pasteClip(before, clip, 4);
    expect(before.notes).toEqual([note('n1', 65, 0, 8)]);
  });
});
