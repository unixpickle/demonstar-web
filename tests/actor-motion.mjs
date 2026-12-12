import {readDouble,writeDouble} from '../src/actor-motion.ts';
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


const m=emu.memory,ptr=emu.allocHeap(64),fast=emu.thunkToApi.get(0x41e450);let cases=0;
for(let angle=0;angle<2048;angle++){writeDouble(m,0x5d2e40+angle*8,Math.cos(angle*Math.PI/1024));writeDouble(m,0x5d6e60+angle*8,Math.sin(angle*Math.PI/1024));}
for(const angle of [0,1,128,256,511,512,1023,1024,1536,2047])for(const speed of [-2147483648,-13,-1,0,1,7,2147483647])for(const xy of [[0,0],[-0,-0],[12.25,-31.75],[2147483648,-2147483649],[Infinity,NaN]]){
 const reset=()=>{m.fill(ptr,64,0xa5);m.writeU32(ptr+24,angle);writeDouble(m,ptr+8,xy[0]);writeDouble(m,ptr+16,xy[1]);};
 reset();emu.thunkToApi.delete(0x41e450);const expectedResult=emu.callCallback(0x41e450,[ptr,speed]),expected=m.slice(ptr,64),high=emu.cpu.reg[2];
 reset();emu.thunkToApi.set(0x41e450,fast);const result=emu.callCallback(0x41e450,[ptr,speed]);
 assert.deepEqual(m.slice(ptr,64),expected,`memory angle=${angle} speed=${speed} xy=${xy}`);assert.equal(result,expectedResult);assert.equal(emu.cpu.reg[2],high);cases++;
}
log(`Passed ${cases} movement comparisons: exact double and integer coordinates, negative/overflow speeds, signed zero, nonfinite values and return registers.`);
if(process.env.BENCH){
 const times={};
 for(let round=0;round<4;round++)for(const mode of round%2?['native','x86']:['x86','native']){
  if(mode==='native')emu.thunkToApi.set(0x41e450,fast);else emu.thunkToApi.delete(0x41e450);
  writeDouble(m,ptr+8,12);writeDouble(m,ptr+16,31);m.writeU32(ptr+24,128);
  const start=performance.now();for(let i=0;i<20000;i++)emu.callCallback(0x41e450,[ptr,7]);
  (times[mode]??=[]).push((performance.now()-start)/20000);
 }
 log('Movement microbenchmark ms/call',times);
}
process.exit(0);
