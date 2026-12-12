import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs';
mkdirSync('test-output',{recursive:true});
const referenceDir=process.env.BASELINE_DIR;
assert(referenceDir,'Set BASELINE_DIR to an isolated checkout of the previous release with dependencies installed');
copyFileSync('tests/boss-benchmark.mjs',referenceDir+'/tests/boss-benchmark.mjs');
const prefix=process.env.SCENE==='combat'?'combat':'boss';
const modes=(process.env.MODES||'baseline,optimized').split(','),rows=[];
assert.equal(modes[0],'baseline','Start with the previous-release baseline');
let reference;
for(let round=0;round<Number(process.env.REPEATS||3);round++)for(const mode of round%2?[...modes].reverse():modes){
 const cwd=mode==='baseline'?referenceDir:process.cwd();
 const child=spawnSync(process.execPath,['--import','tsx','tests/boss-benchmark.mjs'],{cwd,env:{...process.env,BOSS_MODE:mode,PROFILE:''},encoding:'utf8',timeout:180000});
 if(child.status!==0)throw Error(child.stdout+'\n'+child.stderr);
 const result=JSON.parse(readFileSync(`${cwd}/test-output/${prefix}-${mode}.json`));
 if(!reference)reference=result;
 assert.equal(result.deathFrame,reference.deathFrame,'Same boss death frame');
 assert.deepEqual(result.state,reference.state,'Enemy, effect, particle and player memory must match');
 if(['optimized','baseline','x86-effects','x86-motion'].includes(mode))assert.deepEqual(result.pixels,reference.pixels,'Every framebuffer must match');
 const row={...result,round,pixels:undefined,state:undefined,samples:undefined,matchesState:true,matchesPixels:['baseline','optimized','x86-effects','x86-motion'].includes(mode)?true:null};
 rows.push(row);console.log(JSON.stringify(row));
 writeFileSync(`test-output/${prefix}-results.json`,JSON.stringify(rows,null,2));
 writeFileSync(`test-output/${prefix}-${mode}-${round}.json`,JSON.stringify(result));
}
