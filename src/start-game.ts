import type { Emulator } from './lib/emu/emulator';

// WM_COMMAND IDs for the 4.04 shareware campaign, in level order.
const levelCommands = [40033, 40052, 40062, 40053, 40063, 40054];

export function startSinglePlayer(emu: Emulator, level = 1) {
  const command = levelCommands[level - 1];
  if (!command) throw new RangeError('Unknown starting level: ' + level);
  // Original menu reset at 0x413a90, followed by the selected single-player command.
  for (const [address, value] of [
    [0x9d9b4c, 14],
    [0x441620, 0],
    [0x43b7dc, 5],
    [0x44161c, 0],
    [0x441618, 0],
  ]) {
    emu.memory.writeU32(address, value);
  }
  emu.postMessage(emu.mainWindow, 0x111, command, 0);
}

export function startWhenReady(
  emu: Emulator,
  onPlaying: () => void,
  onStarting: () => void = () => {},
  level = 1,
) {
  // Queue the command at the end of a completed frame, before message dispatch.
  const address = 0x41ad9e,
    observers = ((emu as Emulator & { codeObservers?: Map<number, () => void> }).codeObservers ??=
      new Map());
  const previous = observers.get(address);
  let requested = false;
  const stop = () => {
    if (observers.get(address) === observe) {
      if (previous) observers.set(address, previous);
      else observers.delete(address);
    }
  };
  const observe = () => {
    previous?.();
    if (!requested) {
      if (emu.mainWindow && emu.memory.readU32(0x9d86ec)) {
        startSinglePlayer(emu, level);
        requested = true;
        onStarting();
      }
    } else if (emu.memory.readU32(0x4425fc) && emu.memory.readU32(0x4425e0) === 1) {
      stop();
      onPlaying();
    }
  };
  observers.set(address, observe);
  return stop;
}
