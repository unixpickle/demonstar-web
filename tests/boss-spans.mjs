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

const m=emu.memory;let cases=0;
const dst=0x200fff0,table=0x204ff00;
for(let i=0;i<256;i++)m.writeU8(table+i,(i*73+19)&255);
for(const address of [0x413f30,0x4148a0]){
 const fast=emu.thunkToApi.get(address);
 for(const n of [0,1,2,3,4,5,6,7,8,9,15,16,17,63,64,255,256,257,640,65537])for(const color of [0,1,127,255]){
  const initial=Uint8Array.from({length:n+32},(_,i)=>(i*13+color)&255);
  m.writeU32(0x9d9b40,n);m.writeU32(0x9d872c,dst);m.writeU32(0x9d8724,table|87);m.writeU8(0x9d9b44,color);
  m.copyFrom(dst-16,initial);emu.thunkToApi.delete(address);
  const expectedResult=emu.callCallback(address,[]),expected=m.slice(dst-16,n+32);
  m.copyFrom(dst-16,initial);emu.thunkToApi.set(address,fast);
  const result=emu.callCallback(address,[]);
  assert.deepEqual(m.slice(dst-16,n+32),expected,`pixels ${address.toString(16)} n=${n} color=${color}`);
  assert.equal(result,expectedResult,`return ${address.toString(16)} n=${n}`);cases++;
 }
}
log(`Passed ${cases} span comparisons against original x86, including 64 KiB boundaries, zero/short lengths, all loop remainders, guard bytes and return values.`);process.exit(0);
