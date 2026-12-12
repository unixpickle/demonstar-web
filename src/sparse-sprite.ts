import type { Memory } from './lib/emu/memory';

function copySpriteRun(memory: Memory, destination: number, source: number, length: number) {
  const src = source & 0xffff,
    dst = destination & 0xffff;
  if (!length || memory.isFlat || length > 0x10000 - src || length > 0x10000 - dst) {
    memory.copyBlock(destination, source, length);
    return;
  }
  const input = memory.ensureSegment(source >>> 16),
    output = memory.ensureSegment(destination >>> 16);
  if (input === output) {
    output.copyWithin(dst, src, src + length);
  } else if (length <= 64) {
    // Small opaque runs are common. Copy without allocating a subarray view.
    for (let i = 0; i < length; i++) output[dst + i] = input[src + i];
  } else {
    output.set(input.subarray(src, src + length), dst);
  }
}

// ds.exe 0x414380: sparse 8-bit sprites. Each row offset points to runs of
// {x, y, length, pixels...}; a zero-length record terminates the stream.
// Copy whole runs instead of emulating the x86 loop around every run.
export function drawSparseSprite(m: Memory, img: number, x: number, y: number): number {
  const width = m.readU32(0x9d86e4),
    height = m.readU32(0x9d9b48);
  if (!img) return height;
  const framebuffer = m.readU32(0x9d86ec);
  if (!framebuffer) return 0;
  const sw = m.readU32(img),
    sh = m.readU32(img + 4);
  if (x >= width || y >= height || x + sw <= 0 || y + sh <= 0) return 0;
  const clipped = x < 0 || y < 0 || x + sw > width || y + sh > height;
  const origin = clipped ? 0 : framebuffer + m.readU32(0x9d8740 + (height - y - 1) * 4) + x;
  let result = sh;
  for (let row = 0; row < sh; row++) {
    const offset = m.readU32(img + 12 + row * 4);
    if (offset) {
      let p = img + offset;
      while (m.readU32(p + 4) === row) {
        const n = m.readU32(p + 8),
          sx = m.readU32(p) | 0;
        if (clipped) {
          let dx = x + sx,
            src = p + 12,
            count = n;
          const dy = y + row;
          result = dx;
          if (dy >= height) return result;
          if (dy >= 0 && dx < width && dx + count > 0) {
            if (dx < 0) {
              src -= dx;
              count += dx;
              dx = 0;
              result = 0;
            }
            count = Math.min(count, width - dx);
            copySpriteRun(
              m,
              framebuffer + m.readU32(0x9d8740 + (height - dy - 1) * 4) + dx,
              src,
              count,
            );
          }
        } else {
          copySpriteRun(m, origin + sx - m.readU32(0x9d8740 + row * 4), p + 12, n);
        }
        p += 12 + n;
      }
      if (!clipped) result = p;
      if ((m.readU32(p + 8) | 0) < 1) return result;
    }
    result = sh;
  }
  return result;
}
