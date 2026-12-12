import type { Memory } from './lib/emu/memory';
// Reused scratch view: the interpreter allocated a buffer for every x87 load
// and store. Reads still go through Memory so segment boundaries are safe.
const scratch = new DataView(new ArrayBuffer(8));
export function readDouble(m: Memory, p: number): number {
  scratch.setUint32(0, m.readU32(p), true);
  scratch.setUint32(4, m.readU32(p + 4), true);
  return scratch.getFloat64(0, true);
}
export function writeDouble(m: Memory, p: number, v: number) {
  scratch.setFloat64(0, v, true);
  m.writeU32(p, scratch.getUint32(0, true));
  m.writeU32(p + 4, scratch.getUint32(4, true));
}
// ds.exe 0x41e450. Preserve operation order and the runtime's binary64 x87
// arithmetic, including integer truncation and the original angle tables.
export function moveActor(m: Memory, p: number, speed: number): number {
  const offset = m.readU32(p + 24) << 3;
  const dy = -(speed * readDouble(m, 0x5d2e40 + offset));
  const x = speed * readDouble(m, 0x5d6e60 + offset) + readDouble(m, p + 8);
  writeDouble(m, p + 8, x);
  const y = dy + readDouble(m, p + 16);
  writeDouble(m, p + 16, y);
  const integer = (v: number) => (Number.isFinite(v) ? Math.trunc(v) : 0);
  m.writeU32(p, integer(x));
  m.writeU32(p + 4, integer(y));
  return y;
}
