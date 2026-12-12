import {installAutomaticFire} from '../src/automatic-fire.ts';
import {createKeyRouter} from '../src/control-state.ts';
import {startWhenReady} from '../src/start-game.ts';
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



// Use the actual shipping button binding, so an HTML mapping regression fails.
const html=readFileSync('index.html','utf8');
const bombKey=Number(html.match(/data-key="(\d+)">Bomb/)[1]);assert.equal(bombKey,32);
let playing=false,n=0,before;
const ammo=()=>emu.memory.readU32(0x5d1d58);
emu.codeObservers=new Map([[0x41ab30,()=>{
 audio.advance(Infinity);if(!playing)return;n++;
 if(n===30){before=ammo();assert.equal(before,3);sendKey(emu,bombKey,true);}
 if(n===31){assert.equal(ammo(),before-1,'Bomb consumes one charge');assert(emu.memory.readU32(0x5d1d5c)>0,'Bomb starts cooldown');sendKey(emu,bombKey,false);}
 if(n===40){assert.equal(ammo(),before-1,'Releasing Bomb stops further use');assert(emu.keyStates.has(17),'Automatic fire is held during gameplay');sendKey(emu,80,true);}
 if(n===41)sendKey(emu,80,false);
 if(n===45){assert.equal(emu.memory.readU32(0x442038),1,'P pauses the original game');assert(!emu.keyStates.has(17),'Automatic fire stops during native pause');sendKey(emu,80,true);}
 if(n===46)sendKey(emu,80,false);
 if(n===50){assert.equal(emu.memory.readU32(0x442038),0,'P resumes the original game');assert(emu.keyStates.has(17),'Automatic fire returns after resume');sendKey(emu,27,true);}
 if(n===51)sendKey(emu,27,false);
 if(n===55){assert(!emu.keyStates.has(17),'Automatic fire stops in native menu');sendKey(emu,27,true);}
 if(n===56)sendKey(emu,27,false);
 if(n===60){assert(emu.keyStates.has(17),'Automatic fire returns after menu');log('PASS: Bomb consumes a charge; automatic fire follows native pause/resume and menu return.');process.exit(0);}
}]]);
installAutomaticFire(emu,createKeyRouter((vk,down)=>sendKey(emu,vk,down)),()=>playing);
startWhenReady(emu,()=>{playing=true;});
emu.onCrash=(...a)=>{log('CRASH',a);process.exit(1)};
setTimeout(()=>process.exit(1),45000);emu.run();
