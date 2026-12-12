"""Lift the supplied PE's x86 basic blocks to static JavaScript (no eval or WASM).
Unsupported instructions retain the verified CPU interpreter semantics.
Requires capstone, pefile. Re-run from project root.
"""
from pathlib import Path
import capstone as C, pefile, json, hashlib
from collections import Counter
p=pefile.PE('public/game/ds.exe');base=p.OPTIONAL_HEADER.ImageBase
sec=next(s for s in p.sections if s.Name.startswith(b'.text'));code=sec.get_data();lo=base+sec.VirtualAddress;hi=lo+len(code)
cs=C.Cs(C.CS_ARCH_X86,C.CS_MODE_32);cs.detail=True;cs.skipdata=True
ins={i.address:i for i in cs.disasm(code,lo) if i.id}
seeds={base+p.OPTIONAL_HEADER.AddressOfEntryPoint}
for s in p.sections:
 if s is sec:continue
 b=s.get_data()
 for off in range(0,len(b)-3,4):
  a=int.from_bytes(b[off:off+4],'little')
  if lo<=a<hi:seeds.add(a)
for i in list(ins.values()):
 if i.group(C.CS_GRP_JUMP) or i.group(C.CS_GRP_CALL):
  for o in i.operands:
   if o.type==C.CS_OP_IMM and lo<=o.imm<hi:seeds.add(o.imm)
  seeds.add(i.address+i.size)
 if i.group(C.CS_GRP_RET):seeds.add(i.address+i.size)
seeds.update([0x427a20,0x4148d0,0x436220,0x42f73c,0x41ee80,0x41f0d0,0x415660,0x414200])
# Decode each referenced address independently, recovering code after embedded tables.
for start in list(seeds):
 if start in ins:continue
 ip=start
 for _ in range(256):
  if ip in ins and ip!=start:break
  i=next(cs.disasm(code[ip-lo:ip-lo+16],ip,count=1),None)
  if not i or not i.id:break
  ins[ip]=i;ip+=i.size
  if i.group(C.CS_GRP_JUMP) or i.group(C.CS_GRP_RET):break
for i in list(ins.values()):
 if i.group(C.CS_GRP_JUMP) or i.group(C.CS_GRP_CALL):
  for o in i.operands:
   if o.type==C.CS_OP_IMM and lo<=o.imm<hi:seeds.add(o.imm)
  seeds.add(i.address+i.size)
regs={n:(k,32,0) for k,n in enumerate(['eax','ecx','edx','ebx','esp','ebp','esi','edi'])}
regs.update({n:(k,16,0)for k,n in enumerate(['ax','cx','dx','bx','sp','bp','si','di'])})
regs.update({n:(k,8,0)for k,n in enumerate(['al','cl','dl','bl'])});regs.update({n:(k,8,8)for k,n in enumerate(['ah','ch','dh','bh'])})
def reg(n):
 k,b,shift=regs[n]
 return f'r[{k}]' if b==32 else f'((r[{k}]>>>{shift})&{(1<<b)-1})'
def addr(o):
 v=o.mem
 if v.segment:raise ValueError('segment')
 parts=[str(v.disp)]
 if v.base:parts.append(reg(cs.reg_name(v.base)))
 if v.index:parts.append(f'{reg(cs.reg_name(v.index))}*{v.scale}')
 return '('+'+'.join(parts)+')>>>0'
def read(o):
 if o.type==C.CS_OP_IMM:return str(o.imm)
 if o.type==C.CS_OP_REG:return reg(cs.reg_name(o.reg))
 if o.type==C.CS_OP_MEM:return f'm.readU{o.size*8}({addr(o)})'
 raise ValueError('operand')
def write(o,v):
 if o.type==C.CS_OP_REG:
  k,b,sh=regs[cs.reg_name(o.reg)]
  if b==32:return f'r[{k}]={v};'
  return f'r[{k}]=(r[{k}]&{~(((1<<b)-1)<<sh)})|((({v})&{(1<<b)-1})<<{sh});'
 if o.type==C.CS_OP_MEM:return f'm.writeU{o.size*8}({addr(o)},{v});'
 raise ValueError('dest')
alu={n:k for k,n in enumerate(['add','or','adc','sbb','and','sub','xor','cmp'])}
conds={'jo':0,'jno':1,'jb':2,'jae':3,'je':4,'jne':5,'jbe':6,'ja':7,'js':8,'jns':9,'jp':10,'jnp':11,'jl':12,'jge':13,'jle':14,'jg':15}
# Changes to the windowed renderer in the supplied 4.04 executable. Key these
# by instruction address so unrelated uses of 320 (including data) stay intact.
viewport_instructions = {
    # Both launch and return use the wide door sprites.
    0x40b310: 'c.eip=0x40b32a;return;',
    0x40b485: 'c.eip=0x40b49f;return;',
    # Windowed camera origin and the centered viewport on a 640-wide desktop.
    0x412e4d: 'r[0]=0;',
    0x41a924: 'm.writeU32(0x44204c,(640-arenaWidth)/2);',
    # The scripted ship, platform and hangar use 320-wide scene coordinates.
    0x417ea6: 'r[2]=c.alu(0,r[2],sceneInsetX,32);',
    0x417ec6: 'r[2]=sceneInsetX;',
    0x41833f: 'r[2]=(r[1]+sceneInsetX*2)>>>0;',
    0x418379: 'r[2]=c.alu(0,r[2],sceneInsetX,32);',
    0x4183a1: 'r[1]=c.alu(0,r[1],sceneInsetX,32);',
    0x41847a: 'r[2]=(2+r[1]+sceneInsetX*2)>>>0;',
}
for address in (0x413373, 0x4135ea, 0x41a742, 0x41a951, 0x41bac6, 0x41bb4c, 0x41bcf1):
    viewport_instructions[address] = 'c.push32(arenaWidth);'
for address in (0x41a752, 0x41a8bc, 0x41a938):
    viewport_instructions[address] = 'm.writeU32(0x442054,arenaWidth);'
for address in (0x40b337, 0x40b359, 0x40b397, 0x40b4ad, 0x40b4cf, 0x40b50b):
    viewport_instructions[address] = f'c.push32(doorY(m,{read(ins[address].operands[0])}));'

counts=Counter();fallback=Counter()
def lift(i):
 mn=i.mnemonic;ops=i.operands;nx=i.address+i.size
 try:
  if any(o.type==C.CS_OP_MEM and o.mem.segment for o in ops):raise ValueError('segment')
  if mn=='mov':return write(ops[0],read(ops[1]))
  if mn=='lea':return write(ops[0],addr(ops[1]))
  if mn=='movzx':return write(ops[0],read(ops[1]))
  if mn=='movsx':return write(ops[0],f'({read(ops[1])}<<{32-ops[1].size*8}>>{32-ops[1].size*8})')
  if mn in alu:
   v=f'c.alu({alu[mn]},{read(ops[0])},{read(ops[1])},{ops[0].size*8})'
   return v+';' if mn=='cmp' else write(ops[0],v)
  if mn=='test':return f'c.alu(4,{read(ops[0])},{read(ops[1])},{ops[0].size*8});'
  if mn in ('inc','dec'):return '{const carry=c.getFlag(1);'+write(ops[0],f'c.alu({0 if mn=="inc" else 5},{read(ops[0])},1,{ops[0].size*8})')+'c.setFlag(1,carry);}'
  if mn=='neg':return write(ops[0],f'c.alu(5,0,{read(ops[0])},{ops[0].size*8})')
  if mn=='not':return write(ops[0],'~('+read(ops[0])+')')
  if mn=='push' and ops[0].size==4:return f'c.push32({read(ops[0])});'
  if mn=='pop' and ops[0].type==C.CS_OP_REG and ops[0].size==4:return write(ops[0],'c.pop32()')
  if mn=='leave':return 'r[4]=r[5];r[5]=c.pop32();'
  if mn=='cdq':return 'r[2]=r[0]>>31;'
  if mn=='cwde':return 'r[0]=r[0]<<16>>16;'
  if mn=='cld':return 'c.setFlag(1024,false);'
  if mn=='std':return 'c.setFlag(1024,true);'
  if mn=='nop':return ''
  if mn=='ret':return 'c.eip=c.pop32()>>>0;'+(f'r[4]+={ops[0].imm};'if ops else '')+'return;'
  if mn=='call':return f'{{const target=({read(ops[0])})>>>0;c.push32({nx});c.eip=target;return;}}'
  if mn=='jmp':return f'c.eip=({read(ops[0])})>>>0;return;'
  if mn in conds:return f'c.eip=c.testCC({conds[mn]})?{ops[0].imm}:{nx};return;'
  if mn.startswith('set') and 'j'+mn[3:] in conds:return write(ops[0],f'c.testCC({conds["j"+mn[3:]]})?1:0')
  if mn in ['shl','sal','shr','sar','rol','ror','rcl','rcr']:
   n={'rol':0,'ror':1,'rcl':2,'rcr':3,'shl':4,'sal':4,'shr':5,'sar':7}[mn]
   return '{const n=('+read(ops[1])+')&31;if(n){'+write(ops[0],f'doShift(c,{n},{read(ops[0])},n,{ops[0].size*8})')+'}}'
  if mn=='xchg' and all(o.type==C.CS_OP_REG for o in ops):return '{const a='+read(ops[0])+',b='+read(ops[1])+';'+write(ops[0],'b')+write(ops[1],'a')+'}'
  if mn=='imul' and len(ops)>1 and ops[0].size==4:
   a,b=ops if len(ops)==2 else ops[1:]
   return '{const n=BigInt(('+read(a)+')|0)*BigInt(('+read(b)+')|0);const v=Number(BigInt.asIntN(32,n));'+write(ops[0],'v')+'c.setFlags((c.getFlags()&~2049)|(n!==BigInt(v)?2049:0));}'
 except (ValueError,KeyError):pass
 fallback[mn]+=1
 return f'c.eip={i.address};raw();if(c.eip!=={nx}||c.halted)return;'
blocks={};metadata={};covered=set()
viewport_blocks=set()
for start in sorted(seeds|set(ins)):
 if start in covered and start not in seeds:continue
 ip=start;body=[];num=0;before_fallback=sum(fallback.values())
 while ip in ins:
  if ip!=start and ip in seeds:break
  i=ins[ip]
  covered.add(ip)
  if ip in viewport_instructions:
   body.append(viewport_instructions[ip])
   viewport_blocks.add(start)
  else:
   body.append(lift(i))
  counts[i.mnemonic]+=1;num+=1;ip+=i.size
  if i.group(C.CS_GRP_JUMP) or i.group(C.CS_GRP_CALL) or i.group(C.CS_GRP_RET) or num>=40:break
 if body:
  blocks[start]=''.join(body)+f'c.eip={ip};'
  # The original x86 interpreter has different geometry for these blocks.
  metadata[start]=num if start not in viewport_blocks and before_fallback==sum(fallback.values()) else 0
if viewport_instructions.keys() - covered:
 raise ValueError('Viewport instruction missing from translation')
out=["// Generated by tools/lift_x86.py from ds.exe. Do not edit by hand.","import {arenaWidth, sceneInsetX, doorY} from '../viewport';","import {doShift} from '../lib/emu/x86/shift';",'export function installLiftedCode(emu){const c=emu.cpu,m=emu.memory,r=c.reg,raw=c.step.bind(c);const blocks=new Map([']
for a,s in blocks.items():out.append(f'[{a},()=>{{{s}}}],')
out.extend([' ]);const counts=new Map('+json.dumps(list(metadata.items()))+');let lifted=0,interpreted=0;','c.step=()=>{const ip=c.eip>>>0;const observer=emu.codeObservers?.get(ip);if(observer)observer();const f=blocks.get(ip);if(f){lifted++;if(emu.verifyBlock&&counts.get(ip))emu.verifyBlock(ip,f,raw,counts.get(ip));else f()}else{interpreted++;raw()}};','emu.liftedStats=()=>({lifted,interpreted,blocks:blocks.size});','}'])
Path('src/generated/game-code.js').write_text('\n'.join(out))
report={'viewport_blocks':[hex(a) for a in sorted(viewport_blocks)],'sha256':hashlib.sha256(Path('public/game/ds.exe').read_bytes()).hexdigest(),'blocks':len(blocks),'distinct_decoded_addresses':len(covered),'translated_instruction_emissions':sum(counts.values())-sum(fallback.values()),'interpreter_instruction_emissions':sum(fallback.values()),'fallback_mnemonics':dict(fallback),'source_image_base':base,'text_start':lo,'text_end':hi}
Path('src/generated/lift-report.json').write_text(json.dumps(report,indent=2));print(json.dumps(report,indent=2))
