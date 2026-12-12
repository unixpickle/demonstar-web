// Compare each newly reached static JS block against the original x86 interpreter.
export function installDifferentialCheck(emu){
 const c=emu.cpu,m=emu.memory,seen=new Set();let checked=0,instructions=0;
 emu.verifyBlock=(ip,compiled,raw,n)=>{
  if(seen.has(ip)){compiled();return}seen.add(ip);
  const start={r:Array.from(c.reg),flags:c.getFlags(),eip:c.eip};
  const original=new Map(),methods={};
  for(const bits of [8,16,32]){const name='writeU'+bits;methods[name]=m[name];m[name]=function(addr,value){for(let k=0;k<bits/8;k++){const a=(addr+k)>>>0;if(!original.has(a))original.set(a,m.readU8(a))}return methods[name].call(m,addr,value)}}
  compiled();const result={r:Array.from(c.reg),flags:c.getFlags(),eip:c.eip,mem:new Map([...original].map(([a])=>[a,m.readU8(a)]))};
  Object.assign(m,methods);for(const [a,v] of original)m.writeU8(a,v);c.reg.set(start.r);c.setFlags(start.flags);c.eip=start.eip;
  for(let i=0;i<n;i++)raw();
  const errors=[];for(let i=0;i<8;i++)if(result.r[i]!==c.reg[i])errors.push('r'+i+': '+result.r[i]+' != '+c.reg[i]);
  if(result.eip!==c.eip)errors.push('eip');if(result.flags!==c.getFlags())errors.push('flags '+result.flags+' != '+c.getFlags());
  for(const [a,v]of result.mem)if(m.readU8(a)!==v){errors.push('memory '+a.toString(16));break}
  if(errors.length)throw Error('Translation mismatch at '+ip.toString(16)+' ('+n+' instructions): '+errors.join(', '));
  checked++;instructions+=n;
 };
 return ()=>({checked,instructions});
}
