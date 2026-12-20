'use strict';
const assert=require('node:assert/strict');
const {fs,path,product,root}=require('../mis95-overnight-dec03/paths.cjs');
const variant=process.argv[2];
assert(['shared','compact','graph','scout','tuned','final','check'].includes(variant));
const final=variant==='final'||variant==='check';
const target=path.join(root,'tmp/mis95-throughput',variant,'backend');
const src=path.join(product,'release/mis/win-unpacked/resources/app/backend');
fs.cpSync(src,target,{recursive:true});
const load=name=>fs.readFileSync(path.join(target,'mis',name+'.cjs'),'utf8').replaceAll('\r\n','\n');
const put=(name,data)=>fs.writeFileSync(path.join(target,'mis',name+'.cjs'),data);
function change(s,anchor,value) {
  assert.equal(s.split(anchor).length,2,anchor);
  return s.replace(anchor,()=>value);
}
put('cohort',fs.readFileSync(path.join(__dirname,'cohort.cjs'),'utf8'));
if(!final){
  put('cohort',change(load('cohort'),'c.role==="cpu" && c.job.ordinal<4 ? 0 : ',''));
}
let live=load('live-generation');
live=change(live,'class LiveGeneration extends',"const {joinCohort,resizeCohorts}=require('./cohort.cjs');\nclass LiveGeneration extends");
live=change(live,'for(const j of next)this.entries.set(j.msg.id,j);',
  'for(const j of next){if(!this.entries.has(j.msg.id))joinCohort(this,j);this.entries.set(j.msg.id,j);}\n  resizeCohorts(this);');
live=change(live,'index*7919','Math.imul(index,0x85ebca6b)');
live=change(live,'Math.floor(this.auxStreams/count)','Math.floor(Math.min(64,this.auxStreams)/count)');
put('live-generation',live);
for(const name of ['generation-session','fair-generation']){
  put(name,change(load(name),'maxSeen:c.maxSeen','seen:c.job.group?.[c.role],maxSeen:c.maxSeen'));
}
let gen=load('generation-session');
gen=change(gen,"const r=await this.pool.request('assess',packed(job.base),options,{signal:this.signalFor(job)});",
  "const group=job.group;\n   const r=await (group ? (group.baseline ??= this.pool.request('assess',packed(job.base),options,{signal:group.controller.signal}))\n     : this.pool.request('assess',packed(job.base),options,{signal:this.signalFor(job)}));");
if(['scout','tuned'].includes(variant)||final){
  gen=change(gen,'return {baseEffort:job.msg.baseEffort', "if(group && r.status==='solved')group.primary=r.expanded;\n   return {baseEffort:job.msg.baseEffort");
  gen=change(gen,'return this.pool.request(method,packed(board),options,',
    "return this.pool.request(method,packed(board),method==='assess'?candidateOptions(c.job,options):options,");
  gen=change(gen,"'use strict';","'use strict';\nconst {candidateOptions,rotated}=require('./cohort.cjs');");
  const rotate=s=>change(s,'programs:c.job.programs.length>1?c.job.programs:null','programs:rotated(c)');
  gen=rotate(gen);
  put('fair-generation',rotate(change(load('fair-generation'),"'use strict';","'use strict';\nconst {rotated}=require('./cohort.cjs');")));
  live=change(live,'if(!c.busy&&!this.stopped', 'if(!c.busy&&!c.cooling&&!this.stopped');
  live=change(live,'this.accept(c,await gen.step());c.steps++;',[
    'const before=gen.stats().generated;',
    '    this.accept(c,await gen.step());c.steps++;',
    '    // Avoid flooding the event loop when a neighbourhood runs dry.',
    '    if(before!==gen.stats().generated)c.misses=0;',
    '    else if((c.misses=(c.misses||0)+1)>=8){',
    '     c.cooling=true;',
    '     setTimeout(()=>{c.cooling=false;this.kick();},Math.min(32,c.misses-7)).unref();',
    '    }'].join('\n'));
  if(variant!=='scout'){
    live=change(live,'+1)>=8','+1)>=48');
    live=change(live,'c.misses-7','c.misses-47');
    const adapter=path.join(target,'tools/async-mis-generator.cjs');
    const updated=change(fs.readFileSync(adapter,'utf8'),' if(options.incrementalWork)replace(',
      ' // Rotate immediately after repeated duplicates instead of spending whole pulls on a depleted transform.\n'+
      ' replace("groupIndex = pickArm(groups);","groupIndex = opts.seen && streak >= 3 ? (groupIndex + 1) % groups.length : pickArm(groups);",1);\n'+
      ' if(options.incrementalWork)replace(');
    fs.writeFileSync(adapter,updated);
  }
  if(final){
    live=change(live,'Math.min(64,this.auxStreams)','Math.min(24,this.auxStreams)');
  }
  put('live-generation',live);
}
put('generation-session',gen);
