import type { Memory } from './lib/emu/memory';

// The window, backing bitmap and camera all use the full arena width.
export const arenaWidth = 400;
export const sceneInsetX = (arenaWidth - 320) / 2;

// The wide blast doors and their lights were drawn for a 400 x 480 window.
export function doorY(memory: Memory, y: number): number {
  return y + (memory.readU32(0x442058) - 480) / 2;
}
