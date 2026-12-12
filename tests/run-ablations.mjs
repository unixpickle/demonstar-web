import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
mkdirSync('test-output',{recursive:true});
const modes=(process.env.MODES||'none,canvas,effects,sprites,blend,audio,opaque,optimized').split(',');
const rows=[];let reference,referencePixels;
for(let round=0;round<Number(process.env.REPEATS||3);round++)for(const mode of round%2?[...modes].reverse():modes){
 const child=spawnSync(process.execPath,['--import','tsx','tests/explosion-benchmark.mjs'],{env:{...process.env,ABLATE:mode},encoding:'utf8',timeout:120000});
 if(child.status!==0)throw Error(child.stdout+'\n'+child.stderr);
 const result=JSON.parse(readFileSync('test-output/benchmark-'+mode+'.json','utf8'));
 if(!reference&&mode==='none'){reference=JSON.stringify(result.state);referencePixels=JSON.stringify(result.pixels);}
 result.matchesState=reference?JSON.stringify(result.state)===reference:null;
 if(mode==='optimized'&&JSON.stringify(result.pixels)!==referencePixels)throw Error('Optimized framebuffer differs from baseline');
 if(result.matchesState===false)throw Error('Gameplay state changed: '+mode);
 const row={...result,round,state:undefined,pixels:undefined,samples:undefined};rows.push(row);console.log(JSON.stringify(row));
 writeFileSync('test-output/ablations.json',JSON.stringify(rows,null,2));
 writeFileSync(`test-output/benchmark-${mode}-${round}.json`,JSON.stringify(result));
}
