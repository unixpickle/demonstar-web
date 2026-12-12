import {registerCompatibility,installPostLoad} from '../src/demonstar-compat.ts';
import { readFileSync, readdirSync } from 'fs';
import { Emulator } from '../src/lib/emu/emulator.ts';
import { parsePE } from '../src/lib/pe/index.ts';
import { RegistryStore } from '../src/lib/registry-store.ts';
import { ProfileStore } from '../src/lib/profile-store.ts';

const noop = () => {};
const mockCtx = {
  fillRect: noop, clearRect: noop, strokeRect: noop,
  fillText: noop, strokeText: noop, measureText: () => ({ width: 8 }),
  drawImage: noop, putImageData: noop, getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
  save: noop, restore: noop, translate: noop, scale: noop, rotate: noop,
  setTransform: noop, resetTransform: noop, transform: noop,
  beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
  arc: noop, arcTo: noop, rect: noop, ellipse: noop,
  fill: noop, stroke: noop, clip: noop,
  createLinearGradient: () => ({ addColorStop: noop }),
  createRadialGradient: () => ({ addColorStop: noop }),
  createPattern: () => null,
  font: '', textAlign: 'left', textBaseline: 'top',
  fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter',
  globalAlpha: 1, globalCompositeOperation: 'source-over',
  imageSmoothingEnabled: true, shadowBlur: 0, shadowColor: 'transparent',
  canvas: null,
};
const mockCanvas = {
  width: 800, height: 600,
  getContext: () => mockCtx,
  toDataURL: () => 'data:image/png;base64,',
  addEventListener: noop,
  removeEventListener: noop,
  style: { cursor: 'default' },
  parentElement: { style: { cursor: 'default' } },
};
mockCtx.canvas = mockCanvas;

globalThis.document = { createElement: () => mockCanvas, title: '' };
globalThis.OffscreenCanvas = class {
  constructor(w, h) { this.width = w; this.height = h; }
  getContext() { return { ...mockCtx, canvas: this }; }
};
globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
globalThis.Image = class { set src(_) {} };
globalThis.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: noop };
globalThis.Blob = class { constructor() {} };

function readToArrayBuffer(path) {
  const b = readFileSync(path);
  const ab = new ArrayBuffer(b.byteLength);
  new Uint8Array(ab).set(b);
  return ab;
}

const ab = readToArrayBuffer('public/game/ds.exe');
const emu = new Emulator();
emu.screenWidth=640; emu.screenHeight=480;
emu.registryStore = new RegistryStore(); emu.profileStore = new ProfileStore();
emu.exeName='ds.exe';
for(const name of readdirSync('public/game')) {
 const data=readToArrayBuffer('public/game/'+name);
 emu.additionalFiles.set(name.toLowerCase(),data);
 emu.fs.virtualFiles.push({name,size:data.byteLength});
 emu.fs.virtualFileCache.set(name.toUpperCase(),data);
}
emu.onShowMessageBox=(id,caption,text)=>{ console.log('MESSAGEBOX',caption,text);emu.dismissMessageBox(id,1); };
emu.onShowDialog=(info)=>console.log('DIALOG',JSON.stringify(info));
emu.onCrash=(...a)=>console.log('CRASH',...a);
registerCompatibility(emu);
await emu.load(ab,parsePE(ab),mockCanvas);
installPostLoad(emu);
emu.traceApi=process.env.TRACE==='1';
const hist=new Map();const tick=emu.tick;emu.tick=()=>{hist.set(emu.cpu.eip,(hist.get(emu.cpu.eip)||0)+1);tick()};
emu.run();
setTimeout(()=>{console.log('PROFILE',[...hist].sort((a,b)=>b[1]-a[1]).slice(0,25).map(([a,n])=>[a.toString(16),n]));console.log('STATUS',emu.cpu.eip.toString(16),emu.cpu.haltReason,emu.halted,emu.waitingForMessage);process.exit(0)},20000);
