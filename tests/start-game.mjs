import { startWhenReady } from '../src/start-game.ts';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { AudioHarness } from './audio-harness.mjs';
import { registerCompatibility, installPostLoad } from '../src/demonstar-compat.ts';
import { readFileSync, readdirSync } from 'node:fs';
import { Emulator } from '../src/lib/emu/emulator.ts';
import { parsePE } from '../src/lib/pe/index.ts';
import { RegistryStore } from '../src/lib/registry-store.ts';
import { ProfileStore } from '../src/lib/profile-store.ts';
const { createCanvas, Image, ImageData } = await import(
  process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES
    ? process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES + '/@napi-rs/canvas/index.js'
    : '@napi-rs/canvas'
);
const noop = () => {};
function makeCanvas(w = 640, h = 480) {
  const c = createCanvas(w, h);
  c.style = {};
  c.parentElement = { style: {} };
  c.addEventListener = noop;
  c.removeEventListener = noop;
  return c;
}
const mockCanvas = makeCanvas();
globalThis.document = { createElement: () => makeCanvas(), title: '' };
globalThis.OffscreenCanvas = class {
  constructor(w, h) {
    return makeCanvas(w, h);
  }
};
globalThis.Image = Image;
globalThis.ImageData = ImageData;
globalThis.requestAnimationFrame = (cb) => setImmediate(() => cb(performance.now()));
const log = console.log.bind(console);
const logs = [];
console.log = (...args) => {
  logs.push(args.join(' '));
  if (logs.length > 80) logs.shift();
};
function readToArrayBuffer(path) {
  const b = readFileSync(path);
  const ab = new ArrayBuffer(b.byteLength);
  new Uint8Array(ab).set(b);
  return ab;
}

const ab = readToArrayBuffer('public/game/ds.exe');
const emu = new Emulator();
const audio = new AudioHarness();
emu.webAudio = audio;
emu.screenWidth = 640;
emu.screenHeight = 480;
emu.registryStore = new RegistryStore();
emu.profileStore = new ProfileStore();
emu.exeName = 'ds.exe';
for (const name of readdirSync('public/game')) {
  const data = readToArrayBuffer('public/game/' + name);
  emu.additionalFiles.set(name.toLowerCase(), data);
  emu.fs.virtualFiles.push({ name, size: data.byteLength });
  emu.fs.virtualFileCache.set(name.toUpperCase(), data);
}
emu.onShowMessageBox = (id, caption, text) => {
  console.log('MESSAGEBOX', caption, text);
  emu.dismissMessageBox(id, 1);
};
emu.onShowDialog = (info) => console.log('DIALOG', JSON.stringify(info));
emu.onCrash = (...a) => console.log('CRASH', ...a);
registerCompatibility(emu);
await emu.load(ab, parsePE(ab), mockCanvas);
installPostLoad(emu);

const level = Number(process.env.LEVEL || 1);
let frame = 0;
let playing = false,
  framesAfterStart = 0;
emu.codeObservers = new Map([
  [
    0x41ab30,
    () => {
      frame++;
      audio.advance(Infinity);
      if (playing) framesAfterStart++;
      if (frame > 500) throw Error('One-click start did not reach gameplay');
    },
  ],
  [
    0x41ad9e,
    () => {
      if (framesAfterStart === 30) {
        assert(emu.memory.readU32(0x4425fc));
        assert.equal(emu.memory.readU32(0x4425e0), 1);
        log(
          'PASS: one start request reached live gameplay without Escape or a second click; frame',
          frame,
        );
        process.exit(0);
      }
    },
  ],
]);
startWhenReady(
  emu,
  () => {
    assert(!playing, 'Started exactly once');
    playing = true;
    assert.equal(emu.memory.readU32(0x5d1550), level - 1);
    assert.equal(emu.memory.readCString(0x802ca0), 'B_BACK' + level);
    assert.equal(emu.memory.readU32(0x442054), 400);
    assert.equal(emu.memory.readU32(0x442058), 400);
    assert.equal(emu.memory.readU32(0x43b758), 0);
  },
  undefined,
  level,
);
emu.onCrash = (...a) => {
  log('CRASH', a);
  process.exit(1);
};
setTimeout(() => {
  log('TIMEOUT', frame);
  process.exit(1);
}, 45000);
emu.run();
