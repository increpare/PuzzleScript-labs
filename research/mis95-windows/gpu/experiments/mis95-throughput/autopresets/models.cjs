'use strict';
const {fs,path,assert,hash,gallery,source,release,supervise,engineClient,fail}=require('./common.cjs');
const presets=require('../presets.cjs');
const {serialize}=require('node:v8');
supervise('models',14,async({dir,log,until})=>{
  for(const [i,p] of gallery.entries()){
    const file=path.join(dir,p.f+'.bin');
    if(fs.existsSync(file))continue;
    assert(Date.now()<until-65000);
    const engine=engineClient(),s=source(p);
    try{
      const prepared=await engine.request({op:'compile',source:s},30000);
      assert.equal(prepared.source_sha256,p.sha256);
      const {model}=await engine.request({op:'generation_model',revision:prepared.revision});
      const facts=presets(release,null,p.f,s);
      const bytes=serialize({sha256:p.sha256,model,facts});
      fs.writeFileSync(file+'.tmp',bytes);fs.renameSync(file+'.tmp',file);
      log({i,f:p.f,digest:hash(bytes)});
      if(!(i%10))console.log(i,p.title);
    }finally{await engine.close();}
  }
}).catch(fail);
