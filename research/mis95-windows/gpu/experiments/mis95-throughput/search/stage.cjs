'use strict';
const {fs,path,assert,read,hash,release,verify,previous,stage,save}=require('./common.cjs');
const variant=process.argv[2];
const focus=['focus','family','scout'].includes(variant);
const mode={path:['path','ladder','breed','both'].includes(variant),
  ladder:['ladder','breed'].includes(variant),breed:['breed','both','elite'].includes(variant)};
if(focus)Object.assign(mode,{path:true,focus:true,breed:variant!=='focus',ladder:variant==='scout'});
assert(mode.path||mode.breed);
const dest=stage(variant);
assert.equal(verify(release),previous.builds.after);
const src=name=>fs.readFileSync(path.join(__dirname,name),'utf8').trim();
const changes={};
function edit(file,anchor,patch){
  const code=changes[file]??fs.readFileSync(path.join(release,file),'utf8').replaceAll('\r\n','\n');
  assert.equal(code.split(anchor).length,2,file+' '+anchor);
  changes[file]=code.replace(anchor,()=>patch);
}
const engine='backend/mis/engine-worker.cjs';
edit(engine,"if(r.op==='check_board')",src('route.inc')+"\n if(r.op==='check_board')");
changes['backend/mis/search.cjs']=src('search.cjs')+'\n';
const cpu='backend/mis/generation-session.cjs',gpu='backend/mis/fair-generation.cjs';
if(focus){
  const file='backend/mis/cohort.cjs';
  edit(file,'if(t<groups.length*3 || t%7===0){',`if(cohort.search?.targeted && t%3!==0 && cohort.search.hits.length){
      const recent=cohort.search.hits;
      const picked=recent[t%recent.length];
      const j=groups.findIndex(g=>g.id===picked);
      if(j>=0 && order[j].last!==t)return j;
    }
    if(t<groups.length*(cohort.search?.targeted?1:3) || t%7===0){`);
  edit(file,'const entries=c.job.programs;',`let entries=c.job.programs;
  if(c.job.msg.transforms?.length&&c.job.msg.baseEffort>=96){
    const weight=id=>/^(swap-|remove-|add-|walls-)/.test(id)?0:1;
    entries=entries.slice().sort((x,y)=>weight(x.id)-weight(y.id));
  }`);
  edit(file,'c.job.ordinal<4 ? 0','c.job.ordinal<4 && !(c.job.msg.baseEffort>=96) ? 0');
}
edit(cpu,"repeated:msg.parents==='elite'","repeated:msg.parents==='elite'||!!msg.transforms?.length");
for(const file of [cpu,gpu]){
  const anchor='c.gen=this.adapted.generator.create({...msg,';
  const base=file===cpu?'b':'baseline';
  edit(file,anchor,"const search=require('./search.cjs').createSearch(this,c,"+base+","+JSON.stringify(mode)+");\n  "+anchor+'search,');
}
edit(cpu,"assess:(b,o)=>call('assess',b,o)","assess:(b,o)=>search?search.assess(b,o,(x,y)=>call('assess',x,y)):call('assess',b,o)");
const adapter='backend/tools/async-mis-generator.cjs';
const hook=' if(options.incrementalWork)replace(';
const draw='board = C.runTransform(model, program, pickParent(), frozen, rng);';
const after='const found = await stepWith(arm.program);';
const inject=(a,b)=>' replace('+JSON.stringify(a)+','+JSON.stringify(b)+',1);\n';
edit(adapter,hook,
  inject(draw,'board = opts.search ? opts.search.draw(program, pickParent(), frozen, rng, seen, groups[groupIndex].id) : C.runTransform(model, program, pickParent(), frozen, rng);')+
  inject(after,after+' if (opts.search) opts.search.feedback(found,retrying);')+hook);
if(!fs.existsSync(dest))fs.cpSync(release,dest,{recursive:true});
const manifest=read(path.join(release,'backend/assets-manifest.json')),files={};
for(const [name,text] of Object.entries(changes)){
  fs.writeFileSync(path.join(dest,name),text);
  files[name]=manifest.files[name.slice('backend/'.length)]=hash(text);
}
save(path.join(dest,'backend/assets-manifest.json'),manifest);
const identity=verify(dest);
save(dest+'.json',{variant,mode,identity,files});
console.log(variant,identity);
