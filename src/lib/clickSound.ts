let audioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;

  const AudioContextConstructor =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  if (!AudioContextConstructor) return null;
  if (!audioContext) audioContext = new AudioContextConstructor();
  return audioContext;
}

function scheduleChime(context: AudioContext): void {
  const now = context.currentTime;
  const master = context.createGain();
  const filter = context.createBiquadFilter();

  master.gain.setValueAtTime(0.0001, now);
  master.gain.exponentialRampToValueAtTime(0.05, now + 0.012);
  master.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
  master.connect(context.destination);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(2600, now);
  filter.frequency.exponentialRampToValueAtTime(1100, now + 0.5);
  filter.Q.setValueAtTime(0.7, now);
  filter.connect(master);

  const notes = [
    { frequency: 523.25, delay: 0, gain: 0.6, detune: -3 },
    { frequency: 783.99, delay: 0.045, gain: 0.28, detune: 4 }
  ];

  for (const note of notes) {
    const start = now + note.delay;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();

    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(note.frequency, start);
    oscillator.detune.setValueAtTime(note.detune, start);

    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(note.gain, start + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + 0.44);

    oscillator.connect(envelope);
    envelope.connect(filter);
    oscillator.start(start);
    oscillator.stop(start + 0.5);
  }
}

export function playClickSound(): void {
  const context = getAudioContext();
  if (!context) return;

  try {
    if (context.state === 'suspended') {
      void context
        .resume()
        .then(() => scheduleChime(context))
        .catch(() => undefined);
      return;
    }

    scheduleChime(context);
  } catch {
    // El sonido es decorativo: si el navegador lo bloquea, no interrumpe nada.
  }
}
