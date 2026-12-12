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

let frame=0,clock=100000,deathFrame=0,cpu0,t0;const samples=[],pixels=[],state=[];
const mode=process.env.BOSS_MODE||'optimized',scene=process.env.SCENE||'boss',prefix=scene==='boss'?'boss':'combat';
function patch(addr,name,handler){emu.thunkToApi.set(addr,{dll:'BENCH.DLL',name,stackBytes:0});emu.thunkPages.add(addr>>>12);emu.apiDefs.set('BENCH.DLL:'+name,{stackBytes:0,handler});}
// Test-only invulnerability lets the same inputs reach the actual first boss.
patch(0x426350,'noPlayerDeath',()=>0);
patch(0x419cc0,'clock',()=>{clock+=35;emu.memory.writeU32(0x442010,clock);return clock});
for(const name of ['KERNEL32.DLL:GetTickCount','WINMM.DLL:timeGetTime']){const old=emu.apiDefs.get(name);emu.apiDefs.set(name,{...old,handler:()=>clock});}
emu.apiDefs.set('KERNEL32.DLL:Sleep',{stackBytes:4,handler:()=>0});
const blt=emu.apiDefs.get('GDI32.DLL:BitBlt');
emu.apiDefs.set('GDI32.DLL:BitBlt',{...blt,handler:()=>{emu.screenDirty=true;return deathFrame&&mode!=='canvas'?blt.handler(emu):1;}});
if(mode==='shade')patch(0x413f30,'noShade',()=>{emu.cpu.reg[1]=0;return emu.memory.readU32(0x9d8724)});
if(mode==='fill')patch(0x4148a0,'noFill',()=>{emu.cpu.reg[1]=0;return 0});
if(mode==='effects')for(const addr of [0x404d80,0x404df0,0x404ec0])patch(addr,'noEffects'+addr,()=>0);
if(mode==='blend'){const d=emu.apiDefs.get('PORT.DLL:blendSpan');emu.apiDefs.set('PORT.DLL:blendSpan',{...d,handler:()=>{emu.cpu.reg[1]=0;return 0}});}
// Re-enable the previous implementation one routine at a time.
if(mode==='x86-effects')emu.thunkToApi.delete(0x4145b0);
if(mode==='x86-motion')emu.thunkToApi.delete(0x41e450);
// Span ablations must also use the original wrapper, which calls the patched
// span entry points rather than the direct-JS inner functions.
if(['shade','fill','blend'].includes(mode))emu.thunkToApi.delete(0x4145b0);
const inspector=process.env.PROFILE?await import('node:inspector'):null;
const profiler=inspector?new inspector.Session():null;if(profiler){profiler.connect();profiler.post('Profiler.enable');}
let profileRunning=false;
// Hash mapped segments directly: avoid allocating ~500 KB of test-only copies
// every frame, which would otherwise distort the allocation/GC profile.
const zeroSegment=new Uint8Array(65536);
function hashRanges(ranges){
 assert.equal(emu.memory.isFlat,false);
 const hash=createHash('sha256');
 for(let [ptr,length] of ranges)while(length){
  const offset=ptr&65535,n=Math.min(length,65536-offset);
  hash.update((emu.memory.getSegment(ptr>>>16)||zeroSegment).subarray(offset,offset+n));ptr+=n;length-=n;
 }
 return hash.digest('hex');
}
emu.codeObservers=new Map([[0x41ab30,()=>{
 audio.advance(Infinity);frame++;const m=emu.memory;
 if(frame===60){m.writeU32(0x43d974,12345);emu.postMessage(emu.mainWindow,0x111,40033,0);}
 if(frame===70)sendKey(emu,27,true);if(frame===71)sendKey(emu,27,false);
 if(frame===250)sendKey(emu,17,true);
 m.writeU32(0x5d1624,100);m.writeU32(0x5d1d5c,100);
 if(scene==='combat'&&frame===2000){deathFrame=frame;if(profiler){profiler.post('Profiler.start');profileRunning=true;}}
 cpu0=process.cpuUsage();t0=performance.now();
 if(frame>8000)throw Error('Boss death not reached');
}],[0x411150,()=>{
 const p=emu.readArg(0),m=emu.memory,d=m.readU32(p+0x50);
 if(scene==='boss'&&!deathFrame&&(m.readU32(d+0x28)&1)){
  deathFrame=frame;log('BOSS_DEATH',frame,'size',m.readU32(p+0x3c),m.readU32(p+0x40),'position',m.readU32(p+0x54),m.readU32(p+0x58));
  if(profiler){profiler.post('Profiler.start');profileRunning=true;}
 }
}],[0x41ad9e,()=>{
 if(!deathFrame)return;
 const cpu=process.cpuUsage(cpu0);samples.push({frame:frame-deathFrame,cpuMs:(cpu.user+cpu.system)/1000,wallMs:performance.now()-t0});
 const m=emu.memory;pixels.push(hashRanges([[m.readU32(0x9d86ec),m.readU32(0x9d86e4)*m.readU32(0x9d9b48)]]));
 state.push(hashRanges([[0xb38d60,0x4c594],[0xb88ac0,0x35000],[0x5d1600,0x1000]]));
 if([0,15,45,90].includes(frame-deathFrame))writeFileSync(`test-output/${prefix}-${mode}-${frame-deathFrame}.png`,mockCanvas.toBuffer('image/png'));
 if(samples.length===240){
  const sorted=samples.map(x=>x.cpuMs).sort((a,b)=>a-b);
  const burst=samples.slice(0,60).map(x=>x.cpuMs).sort((a,b)=>a-b);
  const result={mode,scene,burstMeanCpuMs:burst.reduce((a,b)=>a+b,0)/burst.length,burstP95CpuMs:burst[Math.floor(burst.length*.95)],deathFrame,frames:samples.length,meanCpuMs:samples.reduce((n,x)=>n+x.cpuMs,0)/samples.length,p95CpuMs:sorted[Math.floor(sorted.length*.95)],maxCpuMs:sorted.at(-1),pixels,state,samples};
  writeFileSync(`test-output/${prefix}-${mode}.json`,JSON.stringify(result));log('BENCHMARK',JSON.stringify({...result,pixels:undefined,state:undefined,samples:undefined}));
  if(profileRunning)profiler.post('Profiler.stop',(err,{profile})=>{writeFileSync(`test-output/${prefix}-${mode}.cpuprofile`,JSON.stringify(profile));process.exit(0)});else process.exit(0);
 }
}]]);
emu.onCrash=(...a)=>{log('CRASH',a);process.exit(1)};
setTimeout(()=>{log('TIMEOUT',frame);process.exit(1)},180000);emu.run();
