import assert from 'node:assert/strict';
import {AudioHarness} from './audio-harness.mjs';
import {installScreenSteering} from '../src/screen-steering.ts';
import {sendKey} from '../src/input.ts';
import {installDifferentialCheck} from './differential.mjs';
import {registerCompatibility,installPostLoad} from '../src/demonstar-compat.ts';
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'fs';
import { Emulator } from '../src/lib/emu/emulator.ts';
import { parsePE } from '../src/lib/pe/index.ts';
import { RegistryStore } from '../src/lib/registry-store.ts';
import { ProfileStore } from '../src/lib/profile-store.ts';

const {createCanvas,Image,ImageData}=await import(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES?process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES+'/@napi-rs/canvas/index.js':'@napi-rs/canvas');
mkdirSync('test-output',{recursive:true});
const noop=()=>{};
function makeCanvas(w=640,h=480){const c=createCanvas(w,h);c.style={};c.parentElement={style:{}};c.addEventListener=noop;c.removeEventListener=noop;return c;}
const mockCanvas=makeCanvas();
globalThis.document={createElement:()=>makeCanvas(),title:''};
globalThis.OffscreenCanvas=class {constructor(w,h){return makeCanvas(w,h)}};
globalThis.Image=Image;globalThis.ImageData=ImageData;
globalThis.requestAnimationFrame=cb=>setTimeout(()=>cb(performance.now()),16);
const log=console.log.bind(console);const logs=[];console.log=(...args)=>{logs.push(args.join(' '));if(logs.length>80)logs.shift()};
function readToArrayBuffer(path) {
  const b = readFileSync(path);
  const ab = new ArrayBuffer(b.byteLength);
  new Uint8Array(ab).set(b);
  return ab;
}

const ab = readToArrayBuffer('public/game/ds.exe');
const emu = new Emulator();
const soak=Number(process.env.SOAK||0);
const audio=process.env.AUDIO?new AudioHarness():null;
if(audio){emu.webAudio=audio;setInterval(()=>audio.advance(),100);}
let lastFrames=0;const resourceSamples=[];
if(soak)setInterval(()=>{
 const sample={seconds:Math.round((performance.now()-testStart)/1000),frames,heapBytes:emu.heapPtr-emu.heapBase,segments:emu.memory.segments.size,handles:emu.handles.size(),bitmapPixels:emu.handles.findByType('bitmap').reduce((n,[,b])=>n+b.canvas.width*b.canvas.height,0),rssMB:Math.round(process.memoryUsage().rss/1048576),jsMB:Math.round(process.memoryUsage().heapUsed/1048576),externalMB:Math.round(process.memoryUsage().external/1048576),audio:audio?.stats()};
 resourceSamples.push(sample);log('RESOURCES',JSON.stringify(sample));
 assert(frames>lastFrames,'Rendering must continue during sustained play');lastFrames=frames;
 assert(emu.handles.size()<100,'Graphics handles must stay bounded, not grow per frame');
 if(audio){audio.advance();assert.equal(audio.connected.size,audio.sources.size*3,'Only live effects retain audio nodes');}
},15000);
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
if(process.env.RESPONSIVE==='0')emu.win32ResponsiveScheduling=false;
const verification=process.env.VERIFY?installDifferentialCheck(emu):()=>({});
emu.codeObservers=new Map([[0x41ee80,()=>log('MUSIC',Array.from({length:4},(_,i)=>emu.readArg(i).toString(16)),emu.memory.slice(emu.readArg(0),16))],[0x41f0d0,()=>log('MUSIC STOP')]]);
emu.traceApi=process.env.TRACE==='1';
const hist=new Map(),tickDurations=[],eventDelays=[];const testStart=performance.now();let nextPoll=performance.now()+8;
if(process.env.LATENCY)setInterval(()=>{const now=performance.now();if(now-testStart>15000)eventDelays.push(Math.max(0,now-nextPoll));nextPoll=now+8},8);
const tick=emu.tick;emu.tick=()=>{hist.set(emu.cpu.eip,(hist.get(emu.cpu.eip)||0)+1);const start=performance.now();tick();if(process.env.LATENCY&&start-testStart>15000)tickDurations.push(performance.now()-start)};
function latencyReport(){if(!process.env.LATENCY)return;const summarize=a=>{a.sort((x,y)=>x-y);return {samples:a.length,p50:a[Math.floor(a.length*.5)],p95:a[Math.floor(a.length*.95)],max:a.at(-1)}};log('LATENCY_MS',JSON.stringify({responsive:emu.win32ResponsiveScheduling,tick:summarize(tickDurations),eventLoopDelay:summarize(eventDelays)}));}
if(process.env.TOUCH){
 let target=null;installScreenSteering(emu,()=>target,()=>true);
 const check=(x,y)=>{const m=emu.memory;assert(m.readU32(0x4425fc),'Player remains active');const actual={x:(m.readU32(0x5d1600)|0)-(m.readU32(0x43b758)|0),y:m.readU32(0x5d1604)|0};assert(Math.abs(actual.x-x*400)<=8&&Math.abs(actual.y+48-y*400)<=4,JSON.stringify(actual));log('TOUCH ARRIVAL',actual);};
 setTimeout(()=>target={x:.65,y:.4},23000);
 setTimeout(()=>check(.65,.4),28000);
 setTimeout(()=>target={x:.35,y:.6},29000);
 setTimeout(()=>{check(.35,.6);target=null},34000);
 setTimeout(()=>{assert.equal(emu.memory.readU32(0x5d160c),0);assert.equal(emu.memory.readU32(0x5d1610),0);log('TOUCH RELEASE stopped')},36000);
}
emu.run();
let frames=0;const originalBlt=emu.apiDefs.get('GDI32.DLL:BitBlt');emu.apiDefs.set('GDI32.DLL:BitBlt',{...originalBlt,handler:()=>{frames++;return originalBlt.handler(emu)}});
let crashed=false;emu.onCrash=(...a)=>{crashed=true;log('CRASH',a,logs);};
for(const sec of (process.env.EXTENDED?[5,10,20,35,50,65,80,95,110]:[5,10,20,35]))setTimeout(()=>{writeFileSync('test-output/game-'+sec+'.png',mockCanvas.toBuffer('image/png'));log('SNAPSHOT',sec,'frames',frames,'eip',emu.cpu.eip.toString(16),'halted',emu.halted,'MENU',emu.memory.readU32(0x9d7a24).toString(16),'STATE',emu.memory.readU32(0x442018));},sec*1000);
setTimeout(()=>{emu.postMessage(emu.mainWindow,0x111,40033,0);setTimeout(()=>{sendKey(emu,27,true);setTimeout(()=>sendKey(emu,27,false),100);sendKey(emu,17,true)},1000);log('START PLAYER')},12000);
if(!process.env.TOUCH){setTimeout(()=>{sendKey(emu,39,true)},22000);setTimeout(()=>sendKey(emu,39,false),23000);}
if(soak)setTimeout(()=>{log('WARP LEVEL TWO');emu.postMessage(emu.mainWindow,0x111,40052,0)},40000);
if(process.env.EXTENDED){[40052,40062,40053,40063,40054].forEach((cmd,i)=>setTimeout(()=>{log('WARP',cmd);emu.postMessage(emu.mainWindow,0x111,cmd,0)},(40+i*15)*1000));}
setTimeout(()=>{latencyReport();log('PROFILE',[...hist].sort((a,b)=>b[1]-a[1]).slice(0,15).map(([a,n])=>[a.toString(16),n]));log('STATUS',emu.cpu.eip.toString(16),emu.cpu.haltReason,emu.halted,emu.waitingForMessage,'FRAMES',frames,'LIFTED',emu.liftedStats?.(),'VERIFIED',verification());process.exit(crashed?1:0)},soak?soak*1000:process.env.EXTENDED?113000:37000);
