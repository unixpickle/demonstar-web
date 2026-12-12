import type { Emulator } from './lib/emu/emulator';
export type Point = { x: number; y: number };

/** Map CSS object-fit:contain coordinates to the rendered image, excluding bars. */
export function screenPoint(
  x: number,
  y: number,
  r: { left: number; top: number; width: number; height: number },
  width: number,
  height: number,
  clamp = false,
): Point | null {
  const scale = Math.min(r.width / width, r.height / height),
    w = width * scale,
    h = height * scale;
  if (!(w > 0 && h > 0)) return null;
  const nx = (x - r.left - (r.width - w) / 2) / w,
    ny = (y - r.top - (r.height - h) / 2) / h;
  if (!clamp && (nx < 0 || nx > 1 || ny < 0 || ny > 1)) return null;
  return { x: Math.max(0, Math.min(1, nx)), y: Math.max(0, Math.min(1, ny)) };
}

// Original player-one structure and movement integration in DemonStar 4.04.
// Position is in world pixels; rendering subtracts the horizontal camera offset.
// The original ship sprite is centered with a 16-pixel half-height.
// Add a full ship-height (32 pixels) gap below its bottom to clear the finger.
// Game-pixel spacing scales with the rendered canvas.
const TOUCH_OFFSET_Y = 48;
const PLAYER = 0x5d1600,
  INTEGRATE = 0x425b9b;
export function installScreenSteering(
  emu: Emulator,
  getTarget: () => Point | null,
  enabled: () => boolean,
) {
  const host = emu as Emulator & { codeObservers?: Map<number, () => void> };
  const observers = (host.codeObservers ??= new Map());
  const previous = observers.get(INTEGRATE);
  let controlled = false;
  observers.set(INTEGRATE, () => {
    previous?.();
    // ESI is player + 0x14 at this basic-block boundary. Leave player two alone.
    if (emu.cpu.reg[6] !== PLAYER + 0x14) return;
    const m = emu.memory;
    const live =
      m.readU32(0x43c8bc) === 3 &&
      m.readU32(0x4425e0) === 1 &&
      m.readU32(0x4425fc) !== 0 &&
      m.readU32(PLAYER + 0x78c) === 0;
    const target = enabled() && live ? getTarget() : null;
    if (!target) {
      // End touch steering immediately, including its residual momentum.
      // A held arrow/keyboard direction takes over normally instead.
      if (controlled && ![37, 38, 39, 40].some((k) => emu.keyStates.has(k))) {
        m.writeU32(PLAYER + 12, 0);
        m.writeU32(PLAYER + 16, 0);
      }
      controlled = false;
      return;
    }
    const camera = m.readU32(0x43b758) | 0,
      width = m.readU32(0x442054),
      height = m.readU32(0x442058);
    const x = m.readU32(PLAYER) | 0,
      y = m.readU32(PLAYER + 4) | 0;
    const tx = Math.max(
      camera + 16,
      Math.min(camera + width - 16, camera + Math.round(target.x * width)),
    );
    const ty = Math.max(
      m.readU32(0x5d1554) | 0,
      Math.min(m.readU32(0x5d2d98) | 0, Math.round(target.y * height) - TOUCH_OFFSET_Y),
    );
    // Feed the game's own velocity integration, with its original four-pixel
    // per-axis speed limit. Short final steps keep the ship above the finger without oscillation.
    const dx = Math.max(-4, Math.min(4, tx - x)),
      dy = Math.max(-4, Math.min(4, ty - y));
    m.writeU32(PLAYER + 12, dx);
    m.writeU32(PLAYER + 16, dy);
    m.writeU32(PLAYER + 8, 8 + dx * 2); // Original banking sprite range 0..16.
    controlled = true;
  });
}
