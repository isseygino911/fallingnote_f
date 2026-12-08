/** What the playground cares about in a MIDI message. */
export type MidiEvent =
  | { kind: 'on'; channel: number; pitch: number; velocity: number }
  | { kind: 'off'; channel: number; pitch: number }
  | { kind: 'pedal'; down: boolean };

const NOTE_OFF = 0x80;
const NOTE_ON = 0x90;
const CONTROL_CHANGE = 0xb0;
const SUSTAIN = 64;

/**
 * Reads one MIDI message on any channel (0–15). A note-on with velocity 0 is
 * a note-off, as most keyboards send it; velocity is 0–1. Anything else
 * (clock, aftertouch, other controllers) is null.
 */
export function parseMidi(data: ArrayLike<number>): MidiEvent | null {
  if (data.length < 3) return null;
  const type = data[0] & 0xf0;
  const channel = data[0] & 0x0f;
  const a = data[1];
  const b = data[2];
  if (type === NOTE_ON && b > 0) return { kind: 'on', channel, pitch: a, velocity: b / 127 };
  if (type === NOTE_ON || type === NOTE_OFF) return { kind: 'off', channel, pitch: a };
  if (type === CONTROL_CHANGE && a === SUSTAIN) return { kind: 'pedal', down: b >= 64 };
  return null;
}

export type MidiStatus =
  | { kind: 'connecting' }
  | { kind: 'unsupported' }
  | { kind: 'denied' }
  | { kind: 'ready'; inputs: string[] };

/**
 * Listens to every MIDI input, including ones plugged in later. Reports the
 * connected inputs through `onStatus`. Returns a function that stops listening.
 */
export function listenToMidi(
  /** `time` is when the keyboard sent it: seconds on `performance.now`'s clock */
  onEvent: (event: MidiEvent, time: number) => void,
  onStatus: (status: MidiStatus) => void,
): () => void {
  if (!navigator.requestMIDIAccess) {
    onStatus({ kind: 'unsupported' });
    return () => {};
  }
  let access: MIDIAccess | null = null;
  let stopped = false;
  const onMessage = (message: MIDIMessageEvent) => {
    const event = message.data && parseMidi(message.data);
    // the message's own stamp, not when the page got round to it, which drawing can delay
    if (event) onEvent(event, (message.timeStamp || performance.now()) / 1000);
  };
  const attach = () => {
    if (!access) return;
    const inputs = [...access.inputs.values()];
    for (const input of inputs) input.onmidimessage = onMessage;
    onStatus({
      kind: 'ready',
      inputs: inputs.filter((input) => input.state === 'connected').map((input) => input.name ?? 'MIDI keyboard'),
    });
  };

  onStatus({ kind: 'connecting' });
  navigator.requestMIDIAccess().then(
    (granted) => {
      if (stopped) return;
      access = granted;
      access.onstatechange = attach;
      attach();
    },
    () => {
      if (!stopped) onStatus({ kind: 'denied' });
    },
  );
  return () => {
    stopped = true;
    if (!access) return;
    access.onstatechange = null;
    for (const input of access.inputs.values()) input.onmidimessage = null;
  };
}
