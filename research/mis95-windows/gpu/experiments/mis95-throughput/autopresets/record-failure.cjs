'use strict';
// A replay assertion stops the supervisor before it can persist the per-arm
// receipt. Preserve that failure from the durable log before continuing.
// Never retry or overwrite a measured arm, and do not mark it as passed.
const {fs,path,assert,data,get}=require('./common.cjs');
const dir=data('holdout');
let count=0;
for(const name of fs.readdirSync(dir).filter(n=>n.endsWith('.jsonl'))){
  const events=fs.readFileSync(path.join(dir,name),'utf8').trim().split('\n').map(l=>JSON.parse(l));
  const failed=events.at(-2);
  if(failed?.stage!=='replay'||!failed.error?.includes('failed released original-engine replay'))continue;
  assert.equal(events.at(-1).error,failed.error);
  const p=get('holdout','plan')[failed.i];
  assert.equal(failed.f,p.f);assert(p.arms.includes(failed.arm));
  const id=failed.f+'-'+failed.arm;
  const file=path.join(dir,id+'-error.json');
  assert(!fs.existsSync(path.join(dir,id+'.json')));
  if(fs.existsSync(file))assert.deepEqual(get('holdout',id+'-error'),failed);
  else fs.writeFileSync(file,JSON.stringify(failed),{flag:'wx'});
  console.log(id,failed.stage,failed.error.split('\n')[0]);count++;
}
assert(count);
