import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {AudioHarness} from './audio-harness.mjs';
import {sendKey} from '../src/input.ts';
import {registerCompatibility,installPostLoad} from '../src/demonstar-compat.ts';
import {readFileSync,readdirSync,writeFileSync,mkdirSync} from 'node:fs';
import {Emulator} from '../src/lib/emu/emulator.ts';
import {parsePE} from '../src/lib/pe/index.ts';
import {RegistryStore} from '../src/lib/registry-store.ts';
import {ProfileStore} from '../src/lib/profile-store.ts';
const {createCanvas,Image,ImageData}=await import(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES?process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES+'/@napi-rs/canvas/index.js':'@napi-rs/canvas');
mkdirSync('test-output',{recursive:true});
const noop=()=>{};
function makeCanvas(w=640,h=480){const c=createCanvas(w,h);c.style={};c.parentElement={style:{}};c.addEventListener=noop;c.removeEventListener=noop;return c;}
const mockCanvas=makeCanvas();
globalThis.document={createElement:()=>makeCanvas(),title:''};
globalThis.OffscreenCanvas=class {constructor(w,h){return makeCanvas(w,h)}};
globalThis.Image=Image;globalThis.ImageData=ImageData;
globalThis.requestAnimationFrame=cb=>setImmediate(()=>cb(performance.now()));
const log=console.log.bind(console);const logs=[];console.log=(...args)=>{logs.push(args.join(' '));if(logs.length>80)logs.shift()};
function readToArrayBuffer(path) {
  const b = readFileSync(path);
  const ab = new ArrayBuffer(b.byteLength);
  new Uint8Array(ab).set(b);
  return ab;
}

const ab = readToArrayBuffer('public/game/ds.exe');
const emu = new Emulator();
const audio=new AudioHarness();emu.webAudio=audio;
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

// Compare the replacement directly with the original translated x86 routine.
const m=emu.memory,fast=emu.thunkToApi.get(0x4145b0);
const fb=emu.allocHeap(4096),img=emu.allocHeap(8192),width=32,height=24;
m.writeU32(0x9d86ec,fb+32);m.writeU32(0x9d86e4,width);m.writeU32(0x9d9b48,height);
for(let y=0;y<height;y++)m.writeU32(0x9d8740+y*4,y*width);
const tables=0x2000000;m.writeU32(0x9d86e0,tables);
for(let i=0;i<0x100000;i++)m.writeU8(tables+i,(i*73+(i>>>8)*17+19)&255);
const globals=[0x9d871c,0x9d872c,0x9d9b40,0x9d8724,0x9d8728,0x9d9b44];
const reset=()=>{for(const p of globals)m.writeU32(p,0);m.writeU32(0x9d8728,0x413f30);m.writeU32(0x9d8724,tables);};
// The previous release already replaces blendSpan; retain that validated
// primitive in the oracle. Other inner spans execute their original x86.
const inner=[0x413f30,0x413f90,0x4148a0,0x4148d0].map(a=>[a,emu.thunkToApi.get(a)]);
let seed=42,cases=0;
const random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n};
for(let fixture=0;fixture<20;fixture++){
 const w=4+random(40),h=4+random(30);
 m.fill(img,8192,0);m.writeU32(img,w);m.writeU32(img+4,h);
 let p=img+12+h*4;
 for(let y=0;y<h;y++){
  if(random(4)===0)continue;
  m.writeU32(img+12+y*4,p-img);
  for(let x=random(3);x<w;){
   const n=Math.min(1+random(9),w-x);
   m.writeU32(p,x);m.writeU32(p+4,y);m.writeU32(p+8,n);
   for(let i=0;i<n;i++)m.writeU8(p+12+i,1+random(254));
   p+=12+n;x+=n+1+random(4);
  }
 }
 m.writeU32(p+4,0xffffffff);m.writeU32(p+8,0);
 const positions=[[-w,0],[-w+1,0],[-1,-1],[0,0],[1,1],[width-w,height-h],[width-1,height-1],[width,0],[0,height],[0,-h],[0,-h+1]];
 for(let i=0;i<30;i++)positions.push([random(100)-40,random(90)-40]);
 for(const [x,y] of positions)for(const [mode,value] of [[0,0],[0,7],[0,15],[0,-1],[0,16],[1,3],[2,5],[3,149],[4,0]]){
  reset();m.fill(fb,4096,0xa5);emu.thunkToApi.delete(0x4145b0);for(const [a] of inner)if(a!==0x4148d0)emu.thunkToApi.delete(a);
  const oldResult=emu.callCallback(0x4145b0,[img,x,y,value,mode]);assert(!emu.cpu.halted,`oracle halted mode=${mode}`);const expected=m.slice(fb,4096),expectedGlobals=globals.map(p=>m.readU32(p));
  reset();m.fill(fb,4096,0xa5);emu.thunkToApi.set(0x4145b0,fast);for(const [a,t] of inner)emu.thunkToApi.set(a,t);
  const newResult=emu.callCallback(0x4145b0,[img,x,y,value,mode]);
  assert.deepEqual(m.slice(fb,4096),expected,`pixels fixture=${fixture} x=${x} y=${y}`);
  assert.equal(newResult,oldResult,`return fixture=${fixture} x=${x} y=${y}`);assert.deepEqual(globals.map(p=>m.readU32(p)),expectedGlobals,`globals mode=${mode} x=${x} y=${y}`);cases++;
 }
}
log(`Passed ${cases} effect-sprite comparisons against the original x86 wrapper: empty rows, multiple runs, transparency, all edges and fully offscreen, with guard bytes and return values.`);
process.exit(0);
