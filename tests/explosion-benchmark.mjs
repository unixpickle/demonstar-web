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

const mode=process.env.ABLATE||'none',measureStart=350,measureCount=300;
let clock=100000,frame=0,t0=0,cpu0,blendPixels=0,blendCalls=0,drawCalls=0;
const samples=[],state=[],pixels=[];let current={},spawned=0;
// Baseline executes the original translated x86 sprite routine.
if(mode!=='optimized')emu.thunkToApi.delete(0x414380);
function patch(addr,name,handler){emu.thunkToApi.set(addr,{dll:'BENCH.DLL',name,stackBytes:0});emu.thunkPages.add(addr>>>12);emu.apiDefs.set('BENCH.DLL:'+name,{stackBytes:0,handler});}
patch(0x419cc0,'clock',()=>{clock+=35;emu.memory.writeU32(0x442010,clock);return clock});
for(const name of ['KERNEL32.DLL:GetTickCount','WINMM.DLL:timeGetTime']){const old=emu.apiDefs.get(name);emu.apiDefs.set(name,{...old,handler:()=>clock});}
emu.apiDefs.set('KERNEL32.DLL:Sleep',{stackBytes:4,handler:()=>0});
emu.apiDefs.set('KERNEL32.DLL:QueryPerformanceCounter',{stackBytes:4,handler:()=>{const p=emu.readArg(0);emu.memory.writeU32(p,clock);emu.memory.writeU32(p+4,0);return 1}});
const originalBlend=emu.apiDefs.get('PORT.DLL:blendSpan');
emu.apiDefs.set('PORT.DLL:blendSpan',{...originalBlend,handler:()=>{
 if(frame>=measureStart){blendPixels+=emu.memory.readU32(0x9d9b40);blendCalls++;}
 if(mode==='blend'){emu.cpu.reg[1]=0;return 0;}
 return originalBlend.handler(emu);
}});
const originalBitmap=emu.apiDefs.get('PORT.DLL:drawBitmap');
emu.apiDefs.set('PORT.DLL:drawBitmap',{...originalBitmap,handler:()=>{if(frame>=measureStart)drawCalls++;return mode==='opaque'?0:originalBitmap.handler(emu)}});
const originalBlt=emu.apiDefs.get('GDI32.DLL:BitBlt');
emu.apiDefs.set('GDI32.DLL:BitBlt',{...originalBlt,handler:()=>{if(mode==='canvas'){emu.screenDirty=true;return 1;}return originalBlt.handler(emu)}});
if(mode==='audio')emu.webAudio=undefined;
if(mode==='sprites')patch(0x414380,'noSprites',()=>0);
if(mode==='effects')for(const addr of [0x404d80,0x404df0,0x404ec0])patch(addr,'noEffects'+addr,()=>0);

// Only time the game update/render body. Original frame pacing is excluded.
emu.codeObservers=new Map([
 [0x41ab30,()=>{
  audio.advance(Infinity);frame++;
  if(frame===60){emu.memory.writeU32(0x43d974,12345);emu.postMessage(emu.mainWindow,0x111,40033,0);}
  if(frame===70)sendKey(emu,27,true);if(frame===71)sendKey(emu,27,false);
  if(frame===250)sendKey(emu,17,true);
  // Stress the ORIGINAL effect system, not synthetic rectangles: a repeatable
  // grid of eight real explosions every eight frames, with normal animation.
  if(frame>=300&&frame%8===0&&process.env.QUIET!=='1'){
   const r=Array.from(emu.cpu.reg),ip=emu.cpu.eip,flags=emu.cpu.getFlags();
   for(let i=0;i<8;i++){
    emu.callCallback(0x404f90,[i%2?8:3,emu.memory.readU32(0x43b758)+32+(i*37+frame)%256,70+(i*61+frame)%240]);spawned++;
   }
   emu.cpu.reg.set(r);emu.cpu.eip=ip;emu.cpu.setFlags(flags);
  }

  if([350,450,550].includes(frame))sendKey(emu,18,true);
  if([351,451,551].includes(frame))sendKey(emu,18,false);
  if(frame===measureStart){blendPixels=0;blendCalls=0;drawCalls=0;}
  current={blendPixels,blendCalls};
  cpu0=process.cpuUsage();t0=performance.now();
 }],
 [0x41ad9e,()=>{
  if(frame>=measureStart&&frame<measureStart+measureCount){
   const cpu=process.cpuUsage(cpu0);samples.push({ms:performance.now()-t0,cpuMs:(cpu.user+cpu.system)/1000,blendPixels:blendPixels-current.blendPixels,blendCalls:blendCalls-current.blendCalls});
   const m=emu.memory;pixels.push(createHash('sha256').update(m.slice(m.readU32(0x9d86ec),m.readU32(0x9d86e4)*m.readU32(0x9d9b48))).digest('hex'));
   state.push([m.readU32(0x43d974),m.readU32(0x5d1600),m.readU32(0x5d1604),m.readU32(0x4425fc),m.readU32(0x43c8bc)]);
  }
  if(frame===420)writeFileSync('test-output/explosion-scene-'+mode+'.png',mockCanvas.toBuffer('image/png'));
  if(frame===measureStart+measureCount){
   const sorted=samples.map(x=>x.cpuMs).sort((a,b)=>a-b);
   const result={mode,spawned,frames:samples.length,meanCpuMs:samples.reduce((n,x)=>n+x.cpuMs,0)/samples.length,p95CpuMs:sorted[Math.floor(sorted.length*.95)],blendPixels,blendCalls,drawCalls,audio:audio.stats(),state,pixels,samples};
   writeFileSync('test-output/benchmark-'+mode+'.json',JSON.stringify(result));writeFileSync('test-output/benchmark-'+mode+'.png',mockCanvas.toBuffer('image/png'));
   log('BENCHMARK',JSON.stringify({...result,state:undefined,pixels:undefined,samples:undefined}));process.exit(0);
  }
 }]
]);
emu.onCrash=(...a)=>{log('CRASH',a);process.exit(1)};
setTimeout(()=>{log('TIMEOUT',frame,emu.cpu.eip.toString(16));process.exit(1)},120000);
emu.run();
