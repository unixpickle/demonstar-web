import type { Emulator } from '../emulator';
// DirectSound 5 COM ABI -> browser Web Audio. PCM memory remains in guest address space.
interface PCMCache { decoded?:{buffer:AudioBuffer;channels:number;rate:number;bits:number} }
interface Sound { pcm:PCMCache;data:number;size:number;rate:number;channels:number;bits:number;flags:number;position:number;volume:number;pan:number;frequency:number;playing:boolean;loop:boolean;started:number;source?:AudioBufferSourceNode;gain?:GainNode;panner?:StereoPannerNode }
export function registerDsound(emu:Emulator):void{
 const m=emu.memory,sounds=new Map<number,Sound>();
 const api=emu.registerDll('DSOUND.DLL');
 const arg=(i:number)=>emu.readArg(i);
 const put=(p:number,v:number)=>{if(p)m.writeU32(p,v)};
 function com(prefix:string,counts:number[],h:Record<number,()=>number>){
  const table=emu.allocHeap(counts.length*4),obj=emu.allocHeap(4);m.writeU32(obj,table);
  h[0]??=()=>{put(arg(2),obj);return 0};h[1]??=()=>2;h[2]??=()=>1;
  counts.forEach((n,i)=>{const p=emu.dynamicThunkPtr;emu.dynamicThunkPtr+=4;const name=`${prefix}_${obj.toString(16)}_${i}`;m.writeU32(table+i*4,p);emu.thunkPages.add(p>>>12);emu.thunkToApi.set(p,{dll:'DSOUND.DLL',name,stackBytes:n*4});api.register(name,n,h[i]??(()=>0));});return obj;
 }
 function context():AudioContext|undefined{return (emu as any).webAudio;}
 function disconnect(s:Sound){
  if(s.source){s.source.onended=null;s.source.disconnect();s.source=undefined;}
  s.gain?.disconnect();s.panner?.disconnect();s.gain=undefined;s.panner=undefined;
 }
 function stop(s:Sound){s.playing=false;if(s.source){s.source.onended=null;try{s.source.stop()}catch{}}disconnect(s);}
 function format(s:Sound,p:number){if(!p)return;s.channels=m.readU16(p+2);s.rate=m.readU32(p+4);s.bits=m.readU16(p+14);s.frequency=s.rate;}
 function cursor(s:Sound){const align=s.channels*s.bits/8;let p=s.position+(s.playing?Math.floor((performance.now()-s.started)*s.frequency/1000)*align:0);return s.loop?p%s.size:Math.min(p,s.size);}
 function play(s:Sound){stop(s);s.playing=true;s.started=performance.now();const ctx=context();if(!ctx||s.flags&1)return;
  const frames=Math.floor(s.size/(s.channels*s.bits/8));if(!frames)return;
  // Samples persist across Play calls and are shared by DuplicateSoundBuffer.
  // Lock/Unlock invalidate the cache when the game changes PCM data.
  let cached=s.pcm.decoded;
  if(!cached||cached.channels!==s.channels||cached.rate!==s.rate||cached.bits!==s.bits){
   const buffer=ctx.createBuffer(s.channels,frames,s.rate);
   for(let c=0;c<s.channels;c++){const out=buffer.getChannelData(c);for(let i=0;i<frames;i++){const p=s.data+(i*s.channels+c)*(s.bits/8);out[i]=s.bits===8?(m.readU8(p)-128)/128:(m.readU16(p)<<16>>16)/32768;}}
   cached=s.pcm.decoded={buffer,channels:s.channels,rate:s.rate,bits:s.bits};
  }
  const b=cached.buffer;
  const source=ctx.createBufferSource(),gain=ctx.createGain(),pan=ctx.createStereoPanner();source.buffer=b;source.loop=s.loop;source.playbackRate.value=s.frequency/s.rate;gain.gain.value=Math.pow(10,s.volume/2000);pan.pan.value=Math.max(-1,Math.min(1,s.pan/10000));source.connect(gain).connect(pan).connect(ctx.destination);source.onended=()=>{if(s.source===source){s.playing=false;s.position=0;disconnect(s)}};s.source=source;s.gain=gain;s.panner=pan;source.start(0,Math.min(s.position/(s.channels*s.bits/8)/s.rate,b.duration));
 }
 function buffer(s:Sound){
  const obj=com('Buffer',[3,1,1,2,3,4,2,2,2,2,3,8,4,2,2,2,2,2,1,5,1],{
   2:()=>{stop(s);sounds.delete(obj);return 0},
   3:()=>{const p=arg(1);put(p+4,s.flags);put(p+8,s.size);return 0},
   4:()=>{const p=cursor(s);put(arg(1),p%s.size);put(arg(2),(p+Math.floor(s.rate*.03)*s.channels*s.bits/8)%s.size);return 0},
   5:()=>{const p=arg(1);if(p&&arg(2)>=16){m.writeU16(p,1);m.writeU16(p+2,s.channels);put(p+4,s.rate);put(p+8,s.rate*s.channels*s.bits/8);m.writeU16(p+12,s.channels*s.bits/8);m.writeU16(p+14,s.bits);if(arg(2)>=18)m.writeU16(p+16,0)}put(arg(3),18);return 0},
   6:()=>{put(arg(1),s.volume);return 0},7:()=>{put(arg(1),s.pan);return 0},8:()=>{put(arg(1),s.frequency);return 0},
   9:()=>{if(s.playing&&!s.loop&&cursor(s)>=s.size)s.playing=false;put(arg(1),s.playing?(s.loop?5:1):0);return 0},
   11:()=>{s.pcm.decoded=undefined;const offset=arg(1)%s.size,len=(arg(7)&2)?s.size:Math.min(arg(2),s.size);const n=Math.min(len,s.size-offset);put(arg(3),s.data+offset);put(arg(4),n);put(arg(5),len>n?s.data:0);put(arg(6),len-n);return 0},
   12:()=>{s.loop=!!(arg(3)&1);play(s);return 0},
   13:()=>{s.position=arg(1)%s.size;s.started=performance.now();return 0},
   14:()=>{format(s,arg(1));return 0},
   15:()=>{s.volume=arg(1)|0;if(s.gain)s.gain.gain.value=Math.pow(10,s.volume/2000);return 0},
   16:()=>{s.pan=arg(1)|0;if(s.panner)s.panner.pan.value=Math.max(-1,Math.min(1,s.pan/10000));return 0},
   17:()=>{s.frequency=arg(1)||s.rate;if(s.source)s.source.playbackRate.value=s.frequency/s.rate;return 0},
   18:()=>{s.position=cursor(s)%s.size;stop(s);return 0},
   19:()=>{s.pcm.decoded=undefined;return 0},
  });sounds.set(obj,s);return obj;
 }
 api.register('DirectSoundCreate',3,()=>{const out=arg(1);const obj=com('Sound',[3,1,1,4,2,3,3,1,2,2,2],{
  3:()=>{const p=arg(1),out=arg(2),size=m.readU32(p+8)||4096;const s:Sound={pcm:{},data:emu.allocHeap(size),size,rate:22050,channels:1,bits:8,flags:m.readU32(p+4),position:0,volume:0,pan:0,frequency:22050,playing:false,loop:false,started:0};format(s,m.readU32(p+16));put(out,buffer(s));return 0},
  4:()=>{const p=arg(1),size=96;for(let i=4;i<size;i+=4)put(p+i,0);put(p+4,0x00000f7f);put(p+8,100);put(p+12,100000);put(p+16,1);return 0},
  5:()=>{const s=sounds.get(arg(1));if(!s)return 0x80070057;const out=arg(2);put(out,buffer({...s,source:undefined,gain:undefined,panner:undefined,playing:false,position:0}));return 0},
  8:()=>{put(arg(1),4);return 0},
 });put(out,obj);return 0});
 api.register('ord_1',3,()=>emu.apiDefs.get('DSOUND.DLL:DirectSoundCreate')!.handler(emu) as number);
 for(const name of ['DirectSoundEnumerateA','DirectSoundEnumerateW'])api.register(name,2,()=>0);
}
