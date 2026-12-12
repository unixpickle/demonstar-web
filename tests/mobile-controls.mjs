import assert from 'node:assert/strict';
import {installAutomaticFire} from '../src/automatic-fire.ts';
import {stickKeys,createKeyRouter} from '../src/control-state.ts';
import {installMobileControls} from '../src/mobile-controls.ts';
import {screenPoint,installScreenSteering} from '../src/screen-steering.ts';
class Element extends EventTarget {
 width=320;height=400;offsetWidth=62;style={};dataset={};attrs={};captures=new Set();classes=new Set();
 classList={add:x=>this.classes.add(x),remove:x=>this.classes.delete(x)};
 setAttribute(k,v){this.attrs[k]=v} focus(){}
 getBoundingClientRect(){return {left:10,top:20,width:320,height:400}}
 setPointerCapture(id){this.captures.add(id)} hasPointerCapture(id){return this.captures.has(id)}
 releasePointerCapture(id){this.captures.delete(id);pointer(this,'lostpointercapture',id)}
}
function pointer(el,type,id,x=170,y=220){if(['pointerup','pointercancel','lostpointercapture'].includes(type))el.captures.delete(id);const e=new Event(type,{cancelable:true});Object.assign(e,{pointerId:id,clientX:x,clientY:y,button:0});el.dispatchEvent(e)}
const events=[],held=new Set(),router=createKeyRouter((k,d)=>{events.push([k,d]);d?held.add(k):held.delete(k)});
const screen=new Element(),stick=new Element(),knob=new Element(),bomb=new Element();
bomb.dataset.key='32';let ready=false;
const mobile=installMobileControls(screen,stick,knob,[bomb],router,()=>ready);
assert.deepEqual(stickKeys(0,0),[]);assert.deepEqual(stickKeys(5,0),[]);assert.deepEqual(stickKeys(6,0),[39]);
assert.deepEqual(stickKeys(-20,-20),[37,38]);assert.deepEqual(stickKeys(1,20),[40]);
pointer(screen,'pointerdown',1);assert.equal(mobile.getTarget(),null);pointer(stick,'pointerdown',1,200,220);assert.equal(held.size,0);ready=true;
pointer(screen,'pointerdown',1);assert.deepEqual(mobile.getTarget(),{x:.5,y:.5});
pointer(screen,'pointerdown',2,30,40);pointer(screen,'pointerup',2);assert.deepEqual(mobile.getTarget(),{x:.5,y:.5});
pointer(screen,'pointerrawupdate',1,330,20);assert.deepEqual(mobile.getTarget(),{x:1,y:0});
pointer(screen,'pointermove',1,500,600);assert.deepEqual(mobile.getTarget(),{x:1,y:1});
pointer(screen,'pointercancel',1);assert.equal(mobile.getTarget(),null);
pointer(stick,'pointerdown',3);assert.equal(held.size,0,'Center is neutral');
pointer(stick,'pointerrawupdate',3,200,190);assert.deepEqual([...held].sort(),[38,39],'Raw input immediately moves diagonally');
pointer(stick,'pointerdown',4,100,250);pointer(stick,'pointerup',4);assert.deepEqual([...held].sort(),[38,39],'Second finger does not steal joystick');
pointer(bomb,'pointerdown',5);assert(held.has(32),'Bomb sends Space while steering');
pointer(bomb,'pointerdown',6);pointer(bomb,'pointerup',5);assert(held.has(32),'Second finger keeps Bomb held');pointer(bomb,'pointercancel',6);assert(!held.has(32));
router.set('keyboard:up',[38]);pointer(stick,'lostpointercapture',3);assert.deepEqual([...held],[38]);router.set('keyboard:up',[]);
assert.equal(knob.style.transform,'translate(0px,0px)');
pointer(screen,'pointerdown',7);pointer(stick,'pointerdown',8,200,220);assert.equal(mobile.getTarget(),null,'Joystick takes over from screen');assert(held.has(39));
pointer(screen,'pointerdown',9);assert.equal(held.size,0,'Screen takes over from joystick');assert.deepEqual(mobile.getTarget(),{x:.5,y:.5});
pointer(stick,'pointerdown',10,130,220);pointer(bomb,'pointerdown',11);mobile.reset();assert.equal(held.size,0);assert(!stick.captures.size&&!bomb.captures.size&&!screen.captures.size);assert.equal(mobile.getTarget(),null);
pointer(stick,'pointerdown',12,200,220);mobile.cancelSteering();assert.equal(held.size,0,'Keyboard takeover cancels the joystick');
// Automatic fire follows real game state and returns after pause/menu/focus changes.
const fireMemory=new Map([[0x43c8bc,3],[0x4425e0,1],[0x4425fc,1],[0x442038,0]]);
let enabled=true,paused=false,previousCalls=0;
const fireEmu={memory:{readU32:p=>fireMemory.get(p)??0},codeObservers:new Map([[0x41ad9e,()=>previousCalls++]])};
const auto=installAutomaticFire(fireEmu,router,()=>enabled,p=>paused=p),frame=fireEmu.codeObservers.get(0x41ad9e);
frame();assert(held.has(17));const eventCount=events.length;frame();assert.equal(events.length,eventCount,'No redundant key events per frame');
fireMemory.set(0x442038,1);frame();assert(paused);assert(!held.has(17));fireMemory.set(0x442038,0);frame();assert(!paused);assert(held.has(17));
fireMemory.set(0x441618,1);frame();assert(!held.has(17));fireMemory.set(0x441618,0);frame();assert(held.has(17));
fireMemory.set(0x43c8bc,0);frame();assert(!held.has(17));fireMemory.set(0x43c8bc,3);frame();assert(held.has(17));
enabled=false;auto.reset();router.clear();frame();assert(!held.has(17));enabled=true;frame();assert(held.has(17),'Focus/dialog return restores firing');
router.set('keyboard:fire',[17]);router.set('keyboard:fire',[]);assert(held.has(17),'Releasing keyboard fire cannot disable automatic fire');
fireMemory.set(0x4425fc,0);frame();assert(!held.has(17),'No fire without an active player');assert(previousCalls>0);
const box={left:10,top:20,width:400,height:600};
assert.equal(screenPoint(210,25,box,320,400),null,'Letterbox bars do not steer');
assert.deepEqual(screenPoint(210,320,box,320,400),{x:.5,y:.5});
assert.deepEqual(screenPoint(-10,800,box,320,400,true),{x:0,y:1});
// Run the actual steering observer against a bounded game-memory fixture.
const mem=new Map([[0x43c8bc,3],[0x4425e0,1],[0x4425fc,1],[0x5d1600,180],[0x5d1604,300],[0x43b758,20],[0x442054,320],[0x442058,400],[0x5d1554,16],[0x5d2d98,380]]);
const emu={cpu:{reg:[]},memory:{readU32:p=>mem.get(p)??0,writeU32:(p,v)=>mem.set(p,v)},keyStates:new Set()};
emu.cpu.reg[6]=0x5d1614;let target={x:.8,y:.25};installScreenSteering(emu,()=>target,()=>true);
const tick=emu.codeObservers.get(0x425b9b);
for(let i=0;i<100;i++){tick();assert(Math.abs(mem.get(0x5d160c))<=4&&Math.abs(mem.get(0x5d1610))<=4);mem.set(0x5d1600,mem.get(0x5d1600)+mem.get(0x5d160c));mem.set(0x5d1604,mem.get(0x5d1604)+mem.get(0x5d1610));}
assert.equal(mem.get(0x5d1600),276);assert.equal(mem.get(0x5d1604)+48,100,'Ship settles a full ship-height above the finger');assert.equal(mem.get(0x5d160c),0);assert.equal(mem.get(0x5d1610),0);
target={x:0,y:1};tick();assert(mem.get(0x5d160c)<0&&mem.get(0x5d1610)>0);target=null;tick();assert.equal(mem.get(0x5d160c),0);assert.equal(mem.get(0x5d1610),0);
mem.set(0x5d160c,2);emu.cpu.reg[6]=0x5d1db8;target={x:1,y:0};tick();assert.equal(mem.get(0x5d160c),2,'Player two is untouched');
emu.cpu.reg[6]=0x5d1614;mem.set(0x4425e0,0);tick();assert.equal(mem.get(0x5d160c),2,'Scripted introduction is untouched');
console.log('Passed: screen mapping, raw/move input, cancellation, joystick diagonals and finger ownership, automatic fire lifecycle, takeover, bounded pursuit, arrival without oscillation, release, and scripted/player-two isolation.');

// Audio initialization must not replace movement observers during browser boot.
const savedFetch=globalThis.fetch,savedAudio=globalThis.Audio;
globalThis.fetch=async()=>({json:async()=>[]});globalThis.Audio=class {};
const {installMusic}=await import('../src/music.ts');
await installMusic(emu,{createMediaElementSource:()=>({connect(node){return node}}),createGain:()=>({gain:{value:0},connect(){}})});
assert.equal(emu.codeObservers.get(0x425b9b),tick);assert(emu.codeObservers.has(0x41ee80));
globalThis.fetch=savedFetch;if(savedAudio===undefined)delete globalThis.Audio;else globalThis.Audio=savedAudio;
console.log('Audio boot preserves screen-steering observers.');
