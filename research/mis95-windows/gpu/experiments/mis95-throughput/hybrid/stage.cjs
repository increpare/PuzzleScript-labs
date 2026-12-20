'use strict';
const {fs,path,assert,read,hash,verify,save,preview,release,out}=require('../search/common.cjs');
const frozen=require('../search/freeze.json');

// Patch only the temporary experimental copy of the measured Search build.
function stage() {
  assert.equal(verify(preview),frozen.builds.after);
  assert.equal(verify(release),frozen.builds.before);
  const readFile=(app,name)=>fs.readFileSync(path.join(app,'backend/mis',name+'.cjs'),'utf8').replaceAll('\r\n','\n');
  const changes={
    structure:readLocal('structure'),hybrid:readLocal('hybrid'),
    search:readFile(preview,'search'),cohort:readFile(preview,'cohort'),
    'auto-cohort':readFile(release,'cohort')
  };
  function readLocal(name){return fs.readFileSync(path.join(__dirname,name+'.cjs'),'utf8');}
  function edit(file,anchor,patch){
    assert.equal(changes[file].split(anchor).length,2,file+' '+anchor);
    changes[file]=changes[file].replace(anchor,()=>patch);
  }
  edit('search','module.exports={createSearch};',
    "module.exports={createSearch:require('./hybrid.cjs').wrap(createSearch)};");
  edit('search','    if(mode.focus&&route&&/^(add-',[
    '    if(c.translate && id===c.translateId){',
    '      const candidate=c.translate(parent,frozen,rng,seen);',
    '      current=compare(candidate,route);',
    '      return candidate;',
    '    }',
    '    if(mode.focus&&route&&/^(add-'
  ].join('\n'));
  for(const name of ['rotated','presetPolicy']){
    const anchor='function '+name+'(c) {';
    edit('cohort',anchor,anchor+"\n  if(c.lane==='auto')return require('./auto-cohort.cjs')."+name+"(c);\n  c=c.guided??c;");
  }
  const dest=path.join(out,'hybrid-build',hash(JSON.stringify(changes)).slice(0,16));
  const manifest=read(path.join(preview,'backend/assets-manifest.json'));
  if(!fs.existsSync(dest))fs.cpSync(preview,dest,{recursive:true});
  for(const [name,source] of Object.entries(changes)){
    const file='mis/'+name+'.cjs';
    fs.writeFileSync(path.join(dest,'backend',file),source);
    manifest.files[file]=hash(source);
  }
  save(path.join(dest,'backend/assets-manifest.json'),manifest);
  return {dest,identity:verify(dest)};
}
module.exports={stage};
