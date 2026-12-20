'use strict';
const {fs,path,assert,read,hash,verify,save,out}=require('../search/common.cjs');
const frozen=require('../hybrid/evidence.json');

function stage(){
  const original=require('../hybrid/stage.cjs').stage();
  assert.equal(original.identity,frozen.builds.hybrid);
  const local=name=>fs.readFileSync(path.join(__dirname,name+'.cjs'),'utf8');
  const changes={signature:local('signature')};
  function edit(name,anchor,patch){
    const src=changes[name]??fs.readFileSync(path.join(original.dest,'backend/mis',name+'.cjs'),'utf8');
    assert.equal(src.split(anchor).length,2,name+' '+anchor);
    changes[name]=src.replace(anchor,()=>patch);
  }
  edit('engine-worker',"if(r.op==='search_route'){",[
    "if(r.op==='diversity_signature'){",
    "  const b=board(r.board),s=r.solution;",
    "  assert(Array.isArray(s)&&s.length&&s.length<=256&&(s.length+1)*b.cells.length<=524288);",
    "  prepared.activateOriginal();",
    "  const frames=MISCore.diversityFrames(model,b,s);",
    "  return frames&&require('./signature.cjs').summarize(model,frames,r.modes);",
    "}",
    "if(r.op==='diversity_cross'){",
    "  prepared.activateOriginal();",
    "  return originalValidate(model,board(r.a),r.sb)||originalValidate(model,board(r.b),r.sa);",
    "}",
    "if(r.op==='search_route'){"
  ].join('\n'));
  edit('search','  const {stats,pool,quality}=shared;',[
    '  const {stats,pool,quality}=shared;',
    "  const strategy=c.lane==='guided'&&session.diversity;",
    '  if(strategy)group.diversity=strategy;'
  ].join('\n'));
  edit('search','    if(c.translate && id===c.translateId){',[
    '    if(strategy){',
    '      c.lastOrigin=id;',
    '      const trace=strategy.parent(rng);',
    '      if(trace){parent=trace.board;child=true;}',
    '      const choice=strategy.propose(id,program,parent,trace,route,frozen,rng,seen);',
    '      if(choice){current=compare(choice,route);return choice;}',
    '    }',
    '    if(c.translate && id===c.translateId){'
  ].join('\n'));
  edit('search','    if(retry||!found)return;','    if(retry)c.lastOrigin=null;\n    if(retry||!found)return;');
  edit('cohort','    const local=groups[index];',[
    '    const preferred=cohort.diversity?.select(groups,t);',
    '    if(preferred>=0)return preferred;',
    '    const local=groups[index];'
  ].join('\n'));
  // Add a read-only replay entry point in the temporary package. Capture
  // frames and check the first winning turn in one pass over the engine.
  const coreFile='engine/src/js/mis/mis_core.js';
  const src=fs.readFileSync(path.join(original.dest,'backend',coreFile),'utf8');
  const begin=src.indexOf('function replayFrames('),end=src.indexOf('return frames;',begin);
  assert(begin>=0&&end>begin);
  const capture=src.slice(begin,end).replace('function replayFrames(','function diversityFrames(')
    .replace('loadBoardIntoEngine(model, board);','loadBoardIntoEngine(model, board); if(wonFlag || winconditionsNow())return null;')
    .replace('engineStep(solution[i]);','if((engineStep(solution[i]).won || winconditionsNow()) !== (i===solution.length-1))return null;');
  assert(capture.includes('i===solution.length-1')&&capture.includes('wonFlag'));
  const traced=src.slice(0,begin)+capture+'return frames; }\n\t'+src.slice(begin)
    .replace('replayFrames: replayFrames,','diversityFrames: diversityFrames, replayFrames: replayFrames,');
  assert(traced.includes('diversityFrames: diversityFrames,'));
  const dest=path.join(out,'diversity-build',hash(JSON.stringify(changes)+traced).slice(0,16));
  const manifest=read(path.join(original.dest,'backend/assets-manifest.json'));
  if(!fs.existsSync(dest))fs.cpSync(original.dest,dest,{recursive:true});
  for(const [name,source] of Object.entries(changes)){
    const file='mis/'+name+'.cjs';
    fs.writeFileSync(path.join(dest,'backend',file),source);
    manifest.files[file]=hash(source);
  }
  fs.writeFileSync(path.join(dest,'backend',coreFile),traced);
  manifest.files[coreFile]=hash(traced);
  save(path.join(dest,'backend/assets-manifest.json'),manifest);
  return {dest,identity:verify(dest),control:original.identity};
}
module.exports={stage};
