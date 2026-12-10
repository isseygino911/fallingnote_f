/** Line icons on a 24-unit grid, drawn with the text colour; each is one path. */
const PATHS = {
  mixer: 'M6 4v16M12 4v16M18 4v16M4 9h4M10 15h4M16 7h4',
  sheet: 'M10 17V5l9-2v12M10 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 15a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  pads: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  loop: 'M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3',
  metronome: 'M9 3h6l4 18H5zM12 15l5-9M7.5 15h9',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
  new: 'M14 3H6v18h12V7zM14 3v4h4M12 11v6M9 14h6',
  open: 'M3 6h6l2 2h10v11H3zM3 11h18',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  zoomIn: 'M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13zM15.5 15.5L20 20M10.5 8v5M8 10.5h5',
  zoomOut: 'M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13zM15.5 15.5L20 20M8 10.5h5',
  mute: 'M4 9h4l5-4v14l-5-4H4zM16 9.5l5 5M21 9.5l-5 5',
  solo: 'M4 15v-3a8 8 0 0 1 16 0v3M4 14h3v6H4zM17 14h3v6h-3z',
  arm: 'M12 20a8 8 0 1 1 0-16 8 8 0 0 1 0 16zM12 15a3 3 0 1 1 0-6 3 3 0 0 1 0 6z',
  typing: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  close: 'M6 6l12 12M18 6L6 18',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  plus: 'M12 5v14M5 12h14',
  sustain: 'M4 18h16M6 18V9a6 6 0 0 1 12 0v9',
  duplicate: 'M8 8h12v12H8zM4 16V4h12',
  select: 'M4 8V4h4M12 4h4M20 8V4M20 12v4M20 20h-4M12 20H8M4 20v-4M4 12v0',
  quantize: 'M4 4v16M10 4v16M16 4v16M22 4v16M4 12h3M10 8h3M16 15h3',
} as const;

export type IconName = keyof typeof PATHS;

/** One of the line icons; it says nothing to a screen reader, so its button needs a label. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="line-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
