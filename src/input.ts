import type { Emulator } from './lib/emu/emulator';
const scans: Record<number, number> = {
  8: 14,
  9: 15,
  13: 28,
  16: 42,
  17: 29,
  18: 56,
  27: 1,
  32: 57,
  37: 203,
  38: 200,
  39: 205,
  40: 208,
  112: 59,
  113: 60,
  114: 61,
  115: 62,
  116: 63,
  117: 64,
  118: 65,
  119: 66,
  120: 67,
  121: 68,
};
for (const [start, letters] of [
  [16, 'QWERTYUIOP'],
  [30, 'ASDFGHJKL'],
  [44, 'ZXCVBNM'],
] as const)
  for (let i = 0; i < letters.length; i++) scans[letters.charCodeAt(i)] = start + i;
for (let i = 0; i < 10; i++) scans['1234567890'.charCodeAt(i)] = i + 2;
export function sendKey(emu: Emulator, vk: number, down: boolean) {
  const repeat = emu.keyStates.has(vk);
  if (down) emu.keyStates.add(vk);
  else emu.keyStates.delete(vk);
  const scan = scans[vk] || 0;
  const flags =
    ((scan & 127) << 16) |
    (scan >= 128 ? 0x1000000 : 0) |
    (!down ? 0xc0000000 : repeat ? 0x40000000 : 0) |
    1;
  emu.postMessage(emu.focusedWindow || emu.mainWindow, down ? 0x100 : 0x101, vk, flags >>> 0);
}
