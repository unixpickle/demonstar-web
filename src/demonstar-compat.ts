import { installLiftedCode } from './generated/game-code.js';
import { fpuPop } from './lib/emu/x86/fpu';
import type { Emulator } from './lib/emu/emulator';
import { drawSparseSprite } from './sparse-sprite';
import { moveActor } from './actor-motion';
import { drawEffectSprite, paletteSpan } from './effect-sprite';

// Interface layouts checked against Wine's public dinput.h / dsound.h.
const S_OK = 0,
  E_NOINTERFACE = 0x80004002;
const GUID_SYSKEYBOARD = 0x6f1d2b61;
const scanToVK: Record<number, number> = {
  1: 27,
  28: 13,
  29: 17,
  42: 16,
  54: 16,
  56: 18,
  57: 32,
  72: 38,
  75: 37,
  77: 39,
  80: 40,
  200: 38,
  203: 37,
  205: 39,
  208: 40,
  157: 17,
  184: 18,
  59: 112,
  60: 113,
  61: 114,
  62: 115,
  63: 116,
  64: 117,
  65: 118,
  66: 119,
  67: 120,
  68: 121,
};
for (const [first, letters] of [
  [16, 'QWERTYUIOP'],
  [30, 'ASDFGHJKL'],
  [44, 'ZXCVBNM'],
] as const)
  for (let i = 0; i < letters.length; i++) scanToVK[first + i] = letters.charCodeAt(i);
for (let i = 0; i < 10; i++) scanToVK[i + 2] = '1234567890'.charCodeAt(i);

export function registerCompatibility(emu: Emulator) {
  const mem = emu.memory;
  const api = (dll: string, name: string, argc: number, handler: () => number) =>
    emu.apiDefs.set(dll + ':' + name, { handler, stackBytes: argc * 4 });
  function com(label: string, counts: number[], handlers: Record<number, () => number>) {
    const table = emu.allocHeap(counts.length * 4),
      object = emu.allocHeap(4);
    mem.writeU32(object, table);
    handlers[0] ??= () => {
      mem.writeU32(emu.readArg(2), object);
      return S_OK;
    };
    handlers[1] ??= () => 2;
    handlers[2] ??= () => 1;
    counts.forEach((argc, i) => {
      const addr = emu.dynamicThunkPtr;
      emu.dynamicThunkPtr += 4;
      const name = label + '_' + object.toString(16) + '_' + i;
      mem.writeU32(table + i * 4, addr);
      emu.thunkPages.add(addr >>> 12);
      emu.thunkToApi.set(addr, { dll: 'WEBHOST.DLL', name, stackBytes: argc * 4 });
      api('WEBHOST.DLL', name, argc, handlers[i] ?? (() => S_OK));
    });
    return object;
  }
  function device(guid: number) {
    const keyboard = mem.readU32(guid) === GUID_SYSKEYBOARD;
    console.log('[DINPUT] device', keyboard ? 'keyboard' : 'mouse');
    return com(
      'DID',
      [3, 1, 1, 2, 4, 3, 3, 1, 1, 3, 5, 2, 2, 3, 4, 2, 3, 4, 5, 4, 3, 3, 2, 2, 1, 3, 3, 4],
      {
        3: () => {
          const p = emu.readArg(1);
          mem.writeU32(p + 4, 1);
          mem.writeU32(p + 8, keyboard ? 3 : 2);
          return S_OK;
        },
        9: () => {
          const size = emu.readArg(1),
            ptr = emu.readArg(2);
          for (let i = 0; i < size; i++) mem.writeU8(ptr + i, 0);
          if (keyboard)
            for (const [scan, vk] of Object.entries(scanToVK))
              if (+scan < size && emu.keyStates.has(vk)) mem.writeU8(ptr + +scan, 128);
          return S_OK;
        },
        10: () => {
          const p = emu.readArg(3);
          if (p) mem.writeU32(p, 0);
          return S_OK;
        },
      },
    );
  }
  api('DINPUT.DLL', 'DirectInputCreateA', 4, () => {
    const out = emu.readArg(2);
    const object = com('DI', [3, 1, 1, 4, 5, 2, 3, 3], {
      3: () => {
        const d = device(emu.readArg(1));
        mem.writeU32(emu.readArg(2), d);
        return S_OK;
      },
      4: () => S_OK,
    });
    mem.writeU32(out, object);
    return S_OK;
  });
  api('DPLAYX.DLL', 'ord_4', 5, () => E_NOINTERFACE);
  api('OLE32.DLL', 'CoInitializeEx', 2, () => S_OK);
  api('USER32.DLL', 'DlgDirListA', 5, () => 0);
  // Missing MIDI entry points: correct ABI, report no hardware until synth is installed.
  const midi: Record<string, number> = {
    midiOutClose: 1,
    midiOutUnprepareHeader: 3,
    midiOutLongMsg: 3,
    midiOutPrepareHeader: 3,
    midiOutOpen: 5,
    midiStreamOpen: 6,
    midiStreamProperty: 3,
    midiStreamRestart: 1,
    midiOutReset: 1,
    midiStreamClose: 1,
    midiStreamOut: 3,
    midiOutShortMsg: 2,
  };
  for (const [name, n] of Object.entries(midi))
    api('WINMM.DLL', name, n, () => (name.endsWith('Open') ? 2 : 0));
}

export function installPostLoad(emu: Emulator) {
  emu.win32ResponsiveScheduling = true;
  installLiftedCode(emu);
  emu.apiDefs.set('DSOUND.DLL:ord_1', emu.apiDefs.get('DSOUND.DLL:DirectSoundCreate')!);
  for (const info of emu.thunkToApi.values()) {
    const def = emu.apiDefs.get(info.dll + ':' + info.name);
    if (def) info.stackBytes = def.stackBytes;
  }
  const translated = (address: number, name: string, handler: () => number) => {
    emu.thunkToApi.set(address, { dll: 'PORT.DLL', name, stackBytes: 0 });
    emu.thunkPages.add(address >>> 12);
    emu.apiDefs.set('PORT.DLL:' + name, { stackBytes: 0, handler });
  };
  translated(0x41e450, 'moveActor', () => {
    const y = Math.trunc(moveActor(emu.memory, emu.readArg(0), emu.readArg(1) | 0));
    const n = Number.isFinite(y) ? BigInt(y) : -(1n << 63n);
    emu.cpu.reg[2] = Number(BigInt.asIntN(32, n >> 32n));
    return Number(BigInt.asIntN(32, n));
  });
  translated(0x414380, 'drawSparseSprite', () =>
    drawSparseSprite(emu.memory, emu.readArg(0), emu.readArg(1) | 0, emu.readArg(2) | 0),
  );
  translated(0x4145b0, 'drawEffectSprite', () =>
    drawEffectSprite(
      emu.memory,
      emu.readArg(0),
      emu.readArg(1) | 0,
      emu.readArg(2) | 0,
      emu.readArg(3) | 0,
      emu.readArg(4),
      (address) => emu.callCallback(address, []) ?? 0,
    ),
  );
  for (const [address, name] of [
    [0x413f30, 'shadeSpan'],
    [0x413f90, 'remapSpan'],
    [0x4148a0, 'fillSpan'],
    [0x4148d0, 'blendSpan'],
  ] as const) {
    translated(address, name, () => {
      const result = paletteSpan(emu.memory, address);
      emu.cpu.reg[1] = 0;
      if (address === 0x4148a0) emu.cpu.reg[2] = emu.memory.readU32(0x9d9b40);
      return result;
    });
  }
  // GLB name lookup: last-opened archive wins, result packs archive and entry indices.
  const directories = new Map<number, { count: number; names: Map<string, number> }>();
  translated(0x415660, 'findAsset', () => {
    const m = emu.memory,
      p = emu.readArg(0);
    if (!p) return -1;
    const name = m.readCString(p).toLowerCase();
    if (!name || name.charCodeAt(0) === m.readU8(m.readU32(0x43b8a4))) return -1;
    for (let a = m.readU32(0x44171c) - 1; a >= 0; a--) {
      const ptr = m.readU32(0x441680 + a * 12),
        count = m.readU32(0x441684 + a * 12);
      let dir = directories.get(ptr);
      if (!dir || dir.count !== count) {
        const names = new Map();
        for (let i = 0; i < count; i++) {
          const n = m.readCString(ptr + 12 + i * 28, 16).toLowerCase();
          if (!names.has(n)) names.set(n, i);
        }
        dir = { count, names };
        directories.set(ptr, dir);
      }
      const i = dir.names.get(name);
      if (i !== undefined) return (a << 16) | i;
    }
    return -1;
  });
  // Opaque, clipped, top-down asset -> bottom-up 8-bit framebuffer.
  translated(0x414200, 'drawBitmap', () => {
    const m = emu.memory,
      img = emu.readArg(0);
    if (!img) return 0;
    let x = emu.readArg(1) | 0,
      y = emu.readArg(2) | 0;
    const sw = m.readU32(img),
      sh = m.readU32(img + 4),
      stride = m.readU32(0x9d86e4),
      height = m.readU32(0x9d9b48);
    let w = sw,
      h = sh,
      src = img + 12;
    if (x >= stride || y >= height || x + w <= 0 || y + h <= 0) return 0;
    if (y < 0) {
      src -= y * sw;
      h += y;
      y = 0;
    }
    h = Math.min(h, height - y);
    if (x < 0) {
      src -= x;
      w += x;
      x = 0;
    }
    w = Math.min(w, stride - x);
    let dst = m.readU32(0x9d86ec) + m.readU32(0x9d8740 + (height - y - 1) * 4) + x;
    for (let row = 0; row < h; row++) {
      m.copyBlock(dst, src, w);
      src += sw;
      dst -= stride;
    }
    return dst;
  });
  // PeekMessage is non-blocking on Windows. Yielding two animation frames on each
  // poll was artificially limiting a 35fps game to around 7fps.
  emu.apiDefs.set('USER32.DLL:PeekMessageA', {
    stackBytes: 20,
    handler: () => {
      const p = emu.readArg(0),
        hwnd = emu.readArg(1),
        min = emu.readArg(2),
        max = emu.readArg(3),
        remove = emu.readArg(4);
      const index = emu.messageQueue.findIndex(
        (q) =>
          (!hwnd || q.hwnd === hwnd) && (!(min || max) || (q.message >= min && q.message <= max)),
      );
      if (index < 0) return 0;
      const q = remove & 1 ? emu.messageQueue.splice(index, 1)[0] : emu.messageQueue[index];
      [q.hwnd, q.message, q.wParam, q.lParam, Math.floor(performance.now()), 0, 0].forEach((v, i) =>
        emu.memory.writeU32(p + 4 * i, v),
      );
      return 1;
    },
  });
  // MSVC _stricmp, used repeatedly by the GLB directory lookup (ASCII asset names).
  translated(0x436220, 'stricmp', () => {
    let a = emu.readArg(0),
      b = emu.readArg(1);
    for (;;) {
      let x = emu.memory.readU8(a++),
        y = emu.memory.readU8(b++);
      if (x >= 65 && x <= 90) x += 32;
      if (y >= 65 && y <= 90) y += 32;
      if (x !== y) return x < y ? -1 : 1;
      if (x === 0) return 0;
    }
  });
  // MSVC _ftol: truncate ST(0), return the signed 64-bit result in EDX:EAX.
  translated(0x42f73c, 'ftol', () => {
    const value = Math.trunc(fpuPop(emu.cpu));
    const n = Number.isFinite(value) ? BigInt(value) : -(1n << 63n);
    emu.cpu.reg[2] = Number(BigInt.asIntN(32, n >> 32n));
    return Number(BigInt.asIntN(32, n));
  });
  // Exact translation of ds.exe 0x427a20..0x427a6b: shuffled random lookup table.
  // Preserve MSVC rand state and accepted sequence; replace quadratic duplicate search with a set.
  const name = 'initRandomTable';
  emu.thunkToApi.set(0x427a20, { dll: 'PORT.DLL', name, stackBytes: 0 });
  emu.thunkPages.add(0x427a20 >>> 12);
  emu.apiDefs.set('PORT.DLL:' + name, {
    stackBytes: 0,
    handler: () => {
      let seed = emu.memory.readU32(0x43d974),
        count = 0,
        last = 0;
      const used = new Uint8Array(2048);
      while (count < 2048) {
        seed = (Math.imul(seed, 214013) + 2531011) >>> 0;
        last = (seed >>> 16) & 2047;
        if (used[last]) continue;
        used[last] = 1;
        emu.memory.writeU32(0x5cf520 + count++ * 4, last);
      }
      emu.memory.writeU32(0x43d974, seed);
      emu.memory.writeU32(0x5d1520, 0);
      return last;
    },
  });
}
