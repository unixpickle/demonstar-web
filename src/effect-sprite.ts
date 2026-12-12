import type { Memory } from './lib/emu/memory';

export function paletteSpan(memory: Memory, operation: number): number {
  const length = memory.readU32(0x9d9b40);
  const destination = memory.readU32(0x9d872c);
  if (operation === 0x4148a0) {
    const color = memory.readU8(0x9d9b44);
    memory.fill(destination, length, color);
    return Math.imul(color, 0x01010101) >>> 0;
  }
  const blend = operation === 0x4148d0;
  const shade = operation === 0x413f30;
  const sprite = memory.readU32(0x9d871c);
  const source = shade ? destination : sprite;
  const table = memory.readU32(0x9d8724);
  if (!length) return table;
  const base = table & (blend ? 0xffff0000 : 0xffffff00);
  // The original unrolled x86 loop leaves this pixel's lookup in EAX.
  const resultPixel = length >= 4 ? length - 2 : length - 1;
  const src = source & 0xffff,
    dst = destination & 0xffff;
  if (length <= 0x10000 - src && memory.canWriteDirectSpan(destination, length)) {
    // Each span stays in ordinary RAM. Resolve the segments once per run.
    const input = memory.ensureSegment(source >>> 16),
      output = memory.ensureSegment(destination >>> 16);
    const palette = memory.ensureSegment(base >>> 16);
    let result = table;
    if (blend) {
      for (let i = 0; i < length; i++) {
        const row = input[src + i] << 8;
        const color = palette[row | output[dst + i]];
        output[dst + i] = color;
        if (i === resultPixel) result = base | row | color;
      }
    } else {
      const offset = base & 0xffff;
      for (let i = 0; i < length; i++) {
        const color = palette[offset | input[src + i]];
        output[dst + i] = color;
        if (i === resultPixel) result = base | color;
      }
    }
    return result >>> 0;
  }
  let result = table;
  for (let i = 0; i < length; i++) {
    const index = blend
      ? (memory.readU8(source + i) << 8) | memory.readU8(destination + i)
      : memory.readU8(source + i);
    const color = memory.readU8(base | index);
    memory.writeU8(destination + i, color);
    if (i === resultPixel) result = (((base | index) & 0xffffff00) | color) >>> 0;
  }
  return result;
}

// ds.exe 0x4145b0: walk sparse sprite runs directly, without returning to the
// instruction dispatcher for each row/span. Preserve clipping and globals.
export function drawEffectSprite(
  m: Memory,
  img: number,
  x: number,
  y: number,
  value: number,
  mode: number,
  fallback: (address: number) => number,
): number {
  const width = m.readU32(0x9d86e4),
    height = m.readU32(0x9d9b48);
  if (!img) return height;
  const fb = m.readU32(0x9d86ec);
  if (!fb) return 0;
  const sw = m.readU32(img),
    sh = m.readU32(img + 4);
  if (x >= width || y >= height || x + sw <= 0 || y + sh <= 0) return 0;
  const clipped = x < 0 || y < 0 || x + sw > width || y + sh > height;
  if (mode === 0) {
    if (value < 0 || value > 15) return clipped ? 2 : 1;
    m.writeU32(0x9d8728, 0x4148d0);
    m.writeU32(0x9d8724, m.readU32(0x9d86e0) + (value << 16));
  } else if (mode === 1 || mode === 2) {
    m.writeU32(0x9d8728, mode === 1 ? 0x413f90 : 0x413f30);
    m.writeU32(0x9d8724, m.readU32(0x9d86e0) + ((value + (mode === 1 ? 0x600 : 0x800)) << 8));
  } else if (mode === 3) {
    m.writeU32(0x9d8728, 0x4148a0);
    m.writeU32(0x9d9b44, value);
  }
  const callback = m.readU32(0x9d8728);
  const known =
    callback === 0x4148d0 ||
    callback === 0x413f90 ||
    callback === 0x413f30 ||
    callback === 0x4148a0;
  const origin = clipped ? 0 : fb + m.readU32(0x9d8740 + (height - y - 1) * 4) + x;
  let result = sh;
  for (let row = 0; row < sh; row++) {
    const offset = m.readU32(img + 12 + row * 4);
    result = offset;
    if (offset) {
      let p = img + offset;
      while (m.readU32(p + 4) === row) {
        const n = m.readU32(p + 8),
          sx = m.readU32(p) | 0;
        let count = n,
          src = p + 12,
          dst = 0,
          draw = true;
        m.writeU32(0x9d9b40, n);
        if (clipped) {
          let dx = x + sx;
          const dy = y + row;
          result = dx;
          if (dy >= height) return result;
          draw = dy >= 0 && dx < width && dx + count > 0;
          if (draw) {
            if (dx < 0) {
              src -= dx;
              count += dx;
              dx = 0;
            }
            count = Math.min(count, width - dx);
            dst = fb + m.readU32(0x9d8740 + (height - dy - 1) * 4) + dx;
          }
        } else dst = origin + sx - m.readU32(0x9d8740 + row * 4);
        if (draw) {
          m.writeU32(0x9d871c, src);
          m.writeU32(0x9d872c, dst);
          m.writeU32(0x9d9b40, count);
          result = known ? paletteSpan(m, callback) : fallback(callback);
        }
        p += 12 + n;
      }
      if ((m.readU32(p + 8) | 0) < 1) return result;
    }
    result = sh;
  }
  return result;
}
