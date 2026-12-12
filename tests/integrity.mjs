import {readFileSync,existsSync}from'node:fs';import{createHash}from'node:crypto';import assert from'node:assert/strict';
const manifest=JSON.parse(readFileSync('asset-manifest.json','utf8'));let records=0;
for(const f of manifest){const b=readFileSync('public/game/'+f.file);assert.equal(b.length,f.bytes);assert.equal(createHash('sha256').update(b).digest('hex'),f.sha256,f.file);if(f.file.toLowerCase().endsWith('.glb')){assert.equal(b.subarray(0,6).toString(),'GLB2.0');const n=b.readUInt32LE(8);assert(12+n*28<=b.length);for(let i=0;i<n;i++){const off=12+i*28;assert(b.readUInt32LE(off+4)+b.readUInt32LE(off+8)<=b.length)}records+=n;}}
const lift=JSON.parse(readFileSync('src/generated/lift-report.json','utf8'));assert.equal(lift.sha256,manifest.find(f=>f.file==='ds.exe').sha256);
for(const t of JSON.parse(readFileSync('public/music/manifest.json','utf8')))assert(existsSync('public/music/'+t.file),t.file);
console.log(`Integrity passed: ${manifest.length} original files, ${records} GLB records, executable/translation hash and music assets.`);
