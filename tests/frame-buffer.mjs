import assert from 'node:assert/strict';
import {Memory} from '../src/lib/emu/memory.ts';
import {syncDibToCanvas} from '../src/lib/emu/emu-window.ts';
const memory=new Memory();let allocations=0,last;
const readBuffers=new Set(),copyTo=memory.copyTo.bind(memory);
memory.copyTo=(addr,target)=>{readBuffers.add(target);copyTo(addr,target)};
const ctx={createImageData:(w,h)=>{allocations++;return {width:w,height:h,data:new Uint8ClampedArray(w*h*4)}},putImageData:img=>last=img};
const bmp={width:2,height:2,dibBitsPtr:0x10000,dibBpp:8,dibTopDown:false,dibColorTable:[0,0xff0000,0x00ff00]};
const dc={selectedBitmap:1,canvas:{width:2,height:2},ctx};
const emu={memory,handles:{get:()=>bmp}};
for(let i=0;i<1000;i++){
 memory.writeU8(0x10000,i%2+1);memory.writeU8(0x10004,1);
 syncDibToCanvas(emu,dc);
 assert.deepEqual([...last.data.slice(0,4)],[255,0,0,255]);
 assert.deepEqual([...last.data.slice(8,12)],i%2?[0,255,0,255]:[255,0,0,255]);
}
assert.equal(allocations,1,'Frame pixel storage is reused');
assert.equal(readBuffers.size,1,'Source pixel storage is reused across 1,000 frames');
bmp.dibColorTable[1]=0x0000ff;syncDibToCanvas(emu,dc);assert.deepEqual([...last.data.slice(0,4)],[0,0,255,255],'Palette changes remain visible');
bmp.dibBpp=32;bmp.dibTopDown=true;memory.writeU32(0x10000,0x00123456);syncDibToCanvas(emu,dc);assert.deepEqual([...last.data.slice(0,4)],[0x12,0x34,0x56,255]);
bmp.width=dc.canvas.width=3;syncDibToCanvas(emu,dc);assert.equal(allocations,2);assert.equal(last.width,3);
console.log('Passed: 1,000 frames reuse one pixel buffer, with fresh pixels, palette changes, orientation and resizing.');

// Full palette conversion oracle: odd widths/padding, both row orders, and
// palette changes on the same bitmap. Includes buffers crossing 64 KiB pages.
let checked=0;
for(const w of [1,3,17,320])for(const h of [1,5])for(const topDown of [false,true]){
 bmp.width=dc.canvas.width=w;bmp.height=dc.canvas.height=h;bmp.dibBpp=8;bmp.dibTopDown=topDown;bmp.dibBitsPtr=0x1fff9;
 const stride=(w+3)&~3;const raw=Uint8Array.from({length:stride*h},(_,i)=>(i*73+19)&255);memory.copyFrom(bmp.dibBitsPtr,raw);
 for(let phase=0;phase<3;phase++){
  bmp.dibColorTable=Array.from({length:256},(_,i)=>((i*99991+phase*654321)&0xffffff));
  syncDibToCanvas(emu,dc);
  const expected=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const c=bmp.dibColorTable[raw[(topDown?y:h-1-y)*stride+x]],d=(y*w+x)*4;
   expected.set([c>>>16,(c>>>8)&255,c&255,255],d);
  }
  assert.deepEqual(last.data,expected);checked++;
 }
}
for(const flat of [false,true]){
 const m=new Memory();if(flat)m.enableFlatMode(new ArrayBuffer(0x40000),0x40000);
 const input=Uint8Array.from({length:70000},(_,i)=>i&255),output=new Uint8Array(input.length);
 m.copyFrom(65530,input);m.copyTo(65530,output);assert.deepEqual(output,input);
 assert.deepEqual(m.slice(65530,input.length),input);
}
console.log(`Passed ${checked} complete RGBA comparisons and reusable memory reads across segment boundaries in sparse and flat memory.`);
process.exit(0);
