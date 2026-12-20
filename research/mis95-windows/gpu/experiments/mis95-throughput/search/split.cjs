'use strict';
// Reconstruct exactly the previous deduplicated order. Don't look at any
// generation outcomes when setting aside the next disjoint block.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const script=require.resolve('../autopresets/split.cjs'),requireOld=require('node:module').createRequire(script);
const compute=fs.readFileSync(script,'utf8').split('const file=path.join(__dirname,')[0];
const {keep,split}=new Function('require',compute+'\nreturn {keep,split};')(requireOld);
assert.deepEqual(split,require('../autopresets/holdout.json'));
const start=split.sample.length;
const sample=keep.slice(start,start+40);
for(const key of ['sha256','source','family','f'])assert.equal(new Set([...split.sample,...sample].map(r=>r[key])).size,start+40);
const plan={gallery:split.gallery,sample,firstRank:start+1,clocks:[5000,5000],
  rounds:['full window','stop after four mutually separated harder boards or five seconds'],
  seeds:'original seed and first 32 bits of SHA256 of search/replica/ followed by source SHA256',
  metrics:['capped time to four','misses','full-window harder and fully refined counts','peak fully refined effort']};
const file=path.join(__dirname,'plan.json');
if(!fs.existsSync(file))fs.writeFileSync(file,JSON.stringify(plan,null,2)+'\n',{flag:'wx'});
else assert.deepEqual(require(file),plan);
console.log(plan.gallery.length,sample.length);
