import assert from 'node:assert/strict';
import {Memory} from '../src/lib/emu/memory.ts';
import {registerDsound} from '../src/lib/emu/win32/dsound.ts';
import {AudioHarness} from './audio-harness.mjs';
const memory=new Memory(),apiDefs=new Map();let args=[],heap=0x10000;
const emu={memory,apiDefs,thunkToApi:new Map(),thunkPages:new Set(),dynamicThunkPtr:0xc00000,webAudio:new AudioHarness(),allocHeap:n=>{const p=heap;heap+=(n+7)&~7;return p},readArg:i=>args[i],registerDll:dll=>({register:(name,n,handler)=>apiDefs.set(dll+':'+name,{handler})})};
registerDsound(emu);
function api(name,...a){args=a;return apiDefs.get('DSOUND.DLL:'+name).handler()}
function method(obj,n,...a){const thunk=memory.readU32(memory.readU32(obj)+n*4),info=emu.thunkToApi.get(thunk);return api(info.name,obj,...a)}
api('DirectSoundCreate',0,0x100,0);const device=memory.readU32(0x100);
memory.writeU32(0x208,22050);memory.writeU32(0x210,0x300);memory.writeU16(0x302,1);memory.writeU32(0x304,22050);memory.writeU16(0x30e,8);
method(device,3,0x200,0x104,0);const sound=memory.readU32(0x104),audio=emu.webAudio;
// Natural completion must release the whole source -> gain -> pan graph.
for(let i=0;i<10000;i++){method(sound,12,0,0,0);audio.advance(Infinity);}
assert.equal(audio.connected.size,0,'Finished effects leave no connected audio nodes');
assert.equal(audio.buffersCreated,1,'Unchanged PCM is decoded once, not for each shot');
for(let i=0;i<1000;i++)method(sound,12,0,0,1);
assert.equal(audio.connected.size,3,'Restarted looping effects have only one live graph');
method(sound,18);assert.equal(audio.connected.size,0,'Stop disconnects every node');
method(sound,12,0,0,0);const old=[...audio.sources][0],late=old.onended;
method(sound,12,0,0,0);late?.();assert.equal(audio.connected.size,3,'Old end callbacks cannot stop newer playback');
method(sound,18);
// DirectSound duplicates share PCM; writes must invalidate their decoded cache.
method(device,5,sound,0x108);const duplicate=memory.readU32(0x108);
method(duplicate,12,0,0,0);audio.advance(Infinity);assert.equal(audio.buffersCreated,1);
method(sound,11,0,1,0x400,0x404,0x408,0x40c,0);memory.writeU8(memory.readU32(0x400),255);method(sound,19,0,0,0,0);
method(duplicate,12,0,0,0);assert.equal(audio.buffersCreated,2);assert.equal([...audio.sources][0].buffer.getChannelData(0)[0],127/128);
method(duplicate,2);assert.equal(audio.connected.size,0,'Release disconnects playback');
console.log('Passed: 10,000 completed effects, repeated loops, stop/release, stale callbacks, PCM reuse and duplicate invalidation.',audio.stats());
