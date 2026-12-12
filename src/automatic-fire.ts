import type { Emulator } from './lib/emu/emulator';
import type { createKeyRouter } from './control-state';
/** Re-evaluate at frame boundaries so returning from native menus restores fire. */
export function installAutomaticFire(
  emu: Emulator,
  router: ReturnType<typeof createKeyRouter>,
  enabled: () => boolean,
  onPaused: (paused: boolean) => void = () => {},
) {
  let firing = false;
  function reset() {
    firing = false;
    router.set('auto-fire', []);
  }
  function refresh() {
    const m = emu.memory,
      paused = m.readU32(0x442038) !== 0;
    onPaused(paused);
    const on =
      !paused &&
      m.readU32(0x441618) === 0 &&
      enabled() &&
      m.readU32(0x43c8bc) === 3 &&
      m.readU32(0x4425e0) === 1 &&
      m.readU32(0x4425fc) !== 0;
    if (on !== firing) {
      firing = on;
      router.set('auto-fire', on ? [17] : []);
    }
  }
  const host = emu as Emulator & { codeObservers?: Map<number, () => void> };
  const observers = (host.codeObservers ??= new Map()),
    previous = observers.get(0x41ad9e);
  observers.set(0x41ad9e, () => {
    previous?.();
    refresh();
  });
  return { refresh, reset };
}
