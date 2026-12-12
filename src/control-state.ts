/** Immediate eight-way joystick; small neutral zone prevents accidental drift. */
export function stickKeys(x: number, y: number, deadZone = 6): number[] {
  if (Math.hypot(x, y) < deadZone) return [];
  const keys: number[] = [];
  if (Math.abs(x) >= Math.abs(y) * (Math.SQRT2 - 1)) keys.push(x < 0 ? 37 : 39);
  if (Math.abs(y) >= Math.abs(x) * (Math.SQRT2 - 1)) keys.push(y < 0 ? 38 : 40);
  return keys;
}

/** Merge independent fingers and keyboard keys; emit only actual state changes. */
export function createKeyRouter(emit: (vk: number, down: boolean) => void) {
  const sources = new Map<string, Set<number>>();
  let held = new Set<number>();
  function flush() {
    const next = new Set([...sources.values()].flatMap((s) => [...s]));
    for (const vk of held) if (!next.has(vk)) emit(vk, false);
    for (const vk of next) if (!held.has(vk)) emit(vk, true);
    held = next;
  }
  return {
    set(source: string, keys: number[]) {
      if (keys.length) sources.set(source, new Set(keys));
      else sources.delete(source);
      flush();
    },
    clear() {
      sources.clear();
      flush();
    },
  };
}
