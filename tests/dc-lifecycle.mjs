import assert from 'node:assert/strict';
import {createCanvas} from '@napi-rs/canvas';
import {Emulator} from '../src/lib/emu/emulator.ts';
import {registerDC} from '../src/lib/emu/win32/gdi32/dc.ts';
import {registerSelect} from '../src/lib/emu/win32/gdi32/select.ts';
let surfacesCreated=0;
globalThis.OffscreenCanvas=class {constructor(w,h){surfacesCreated++;return createCanvas(w,h)}};
const emu=new Emulator();let args=[];emu.readArg=i=>args[i];registerDC(emu);registerSelect(emu);
function api(name,...a){args=a;return emu.apiDefs.get('GDI32.DLL:'+name).handler(emu)}
const canvas=createCanvas(8,8),ctx=canvas.getContext('2d');
const bmp=emu.handles.alloc('bitmap',{width:8,height:8,canvas,ctx});const baseline=emu.handles.size();
for(let i=0;i<1000;i++){
 const hdc=api('CreateCompatibleDC',0);api('SelectObject',hdc,bmp);
 const dc=emu.getDC(hdc);dc.ctx.fillStyle='#ff0000';dc.ctx.fillRect(0,0,8,8);
 api('DeleteDC',hdc);
 assert.equal(emu.handles.size(),baseline,'DeleteDC must release its owned default bitmap');
 assert(emu.handles.get(bmp),'Caller bitmap remains alive');
 assert.deepEqual([...ctx.getImageData(0,0,1,1).data],[255,0,0,255],'Drawing is flushed before deleting DC');
}
assert.equal(surfacesCreated,2,'Sequential frames reuse two surfaces instead of creating canvases each frame');
console.log('Passed: 1,000 DC create/select/draw/delete cycles retain no owned handles and preserve caller bitmap pixels.');
process.exit(0);
