import type { Emulator } from './lib/emu/emulator';
interface Track {
  name: string;
  length: number;
  hash: number;
  file: string;
}
/** Original game music requests select offline-rendered versions of the supplied MIDI scores.
 * General MIDI timbre uses TimGM6mb; sound effects remain real-time DirectSound PCM.
 */
export async function installMusic(emu: Emulator, audio: AudioContext) {
  const manifest: Track[] = await fetch('./music/manifest.json').then((r) => r.json());
  const element = new Audio();
  element.preload = 'auto';
  const source = audio.createMediaElementSource(element),
    gain = audio.createGain();
  gain.gain.value = 0.55;
  source.connect(gain).connect(audio.destination);
  let pending: ReturnType<typeof setTimeout> | undefined;
  const observers: Map<number, () => void> =
    (emu as any).codeObservers ?? new Map<number, () => void>();
  observers.set(0x41ee80, () => {
    const p = emu.readArg(0),
      length = emu.readArg(1),
      start = emu.readArg(2);
    if (!start || emu.memory.readU32(0x442178) || !emu.memory.readU32(0x43c8a4)) return;
    let hash = 2166136261;
    for (let i = 0; i < Math.min(length, 512); i++)
      hash = Math.imul(hash ^ emu.memory.readU8(p + i), 16777619) >>> 0;
    const track = manifest.find((t) => t.length === length && t.hash === hash);
    if (!track) {
      console.warn('Unmatched MIDI score', length, hash);
      return;
    }
    if (pending) clearTimeout(pending);
    element.pause();
    const loop = !!emu.readArg(3);
    pending = setTimeout(() => {
      element.src = './music/' + track.file;
      element.loop = loop;
      element.play().catch((e) => console.warn('Music playback', e));
      pending = undefined;
    }, 100);
  });
  observers.set(0x41f0d0, () => {
    element.pause();
    if (emu.memory.readU32(emu.cpu.reg[4] >>> 0) !== 0x41eea9 && pending) {
      clearTimeout(pending);
      pending = undefined;
    }
  });
  (emu as any).codeObservers = observers;
  (emu as any).musicElement = element;
}
