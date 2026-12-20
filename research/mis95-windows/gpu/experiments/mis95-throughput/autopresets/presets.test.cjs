'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {fs,path,out,data,gallery,release,root}=require('./common.cjs');
const variant=process.env.MIS95_AUTO_VARIANT;
const dir=variant?path.join(out,'auto-build',variant):path.join(root,'build/mis95-auto/win-unpacked/resources/app');
function core(app){return require(path.join(app,'backend/engine/src/js/mis/mis_core.js'));}
const C=core(dir),original=core(release);
const load=p=>require('node:v8').deserialize(fs.readFileSync(path.join(data('models'),p.f+'.bin')));
test('the renderer recognizes unedited saved Auto blocks and leaves custom text alone',()=>{
  const vm=require('node:vm');
  const code=fs.readFileSync(path.join(dir,'web/js/mis/mis_app.js'),'utf8');
  const functions=['autoText','presetIdForText','autoPrograms'].map(name=>{
    const start=code.indexOf('\tfunction '+name+'(');
    assert(start>=0);
    return code.slice(start,code.indexOf('\n\t}',start)+3);
  });
  const app={},ctx=vm.createContext({C,app});
  vm.runInContext([code.match(/^\s*const AUTO_HEADER = .*;$/m)[0],...functions].join('\n'),ctx);
  for(const p of gallery){
    const {model,facts}=load(p);
    const prior=original.derivePresets(model,facts);
    app.model=model;app.board=p.job.base;app.presets=C.derivePresets(model,facts);
    if(prior.length<2)continue;
    for(const text of [ctx.autoText(prior),ctx.autoText(app.presets)]){
      assert.equal(ctx.presetIdForText(text),'auto');
      assert.equal(ctx.presetIdForText(text+'\n(custom edit)'),null);
    }
    assert(ctx.autoPrograms().length);
    for(const t of prior)assert.notEqual(ctx.presetIdForText(t.text),'auto');
  }
});
test('manual transforms keep their original text and new presets parse in both engines',()=>{
  let additions=0;
  for(const p of gallery){
    const {model,facts}=load(p),list=C.derivePresets(model,facts);
    assert.deepEqual(list.filter(x=>!x.combined),original.derivePresets(model,facts));
    for(const t of list.filter(x=>x.combined)){
      additions++;
      assert.deepEqual(C.parseTransform(t.text,model).errors,[]);
      assert.deepEqual(original.parseTransform(t.text,model).errors,[]);
    }
  }
  assert(additions>0);
});
test('Auto keeps representatives of all edits seen in the original gallery sample',()=>{
  for(const p of gallery){
    const {model,facts}=load(p),b=p.job.base;
    const list=C.autoPresets(model,b,C.derivePresets(model,facts));
    const prior=JSON.parse(fs.readFileSync(path.join(data('probe-before'),p.f+'.json')));
    for(const r of prior.rows.filter(r=>r.unique)){
      assert(list.some(t=>t.id===r.id),p.title+' '+r.id);
    }
  }
});
test('all generated combinations respect locks, collisions, board dimensions and seeded replay',()=>{
  for(const p of gallery){
    const {model,facts}=load(p),b={...p.job.base,cells:Int32Array.from(p.job.base.cells)};
    const board=C.cloneBoard(b),n=b.w*b.h;
    const all=new Uint8Array(n).fill(1),some=Uint8Array.from(all,(_,i)=>+(i%3===0));
    for(const t of C.derivePresets(model,facts).filter(t=>t.combined)){
      const program=C.parseTransform(t.text,model);
      const apply=locks=>C.runTransform(model,program,b,locks,C.makeRng(p.seed));
      assert(C.boardsEqual(apply(all),board));
      const edit=apply(some);
      assert(C.boardsEqual(edit,apply(some)));
      assert.equal(edit.w,b.w);assert.equal(edit.h,b.h);
      for(let i=0;i<n;i++){
        if(some[i])for(let w=0;w<model.stride;w++)assert.equal(edit.cells[i*model.stride+w],b.cells[i*model.stride+w]);
        for(const layer of model.layerObjects){
          let occupied=0;
          for(const id of layer)if(C.hasBit(edit.cells,i,id,model.stride))occupied++;
          assert(occupied<=1,p.title+' '+t.id);
        }
      }
      assert(C.boardsEqual(board,b));
    }
  }
});
test('Auto feedback is scoped to a cohort and role, never shared with manual work',()=>{
  const {presetPolicy}=require(path.join(dir,'backend/mis/cohort.cjs'));
  const programs=[{id:'one'},{id:'two'}],job={group:{},base:{w:8,h:8},msg:{transforms:programs},programs};
  const policy=presetPolicy({job,role:'cpu'}),groups=programs.map(p=>({...p,pulls:1}));
  assert.equal(policy(groups,0,1,1,{result:{effort:5},base:1},2,false,false),1);
  assert.equal(policy(groups,0,30,1,null,0,false,true),0);
  assert.equal(job.group.presetStats.cpu.ticks,1);
  presetPolicy({job,role:'gpu'});
  assert.equal(job.group.presetStats.gpu.ticks,0);
  assert.equal(presetPolicy({job:{...job,msg:{}},role:'cpu'}),undefined);
  assert.equal(presetPolicy({job:{...job,group:null},role:'gpu'}),undefined);
});
test('workers agree about an edit across rotated menus and revisit alternatives',()=>{
  const {presetPolicy}=require(path.join(dir,'backend/mis/cohort.cjs'));
  const programs=['left','center','right'].map(id=>({id,pulls:1}));
  const job={group:{},base:{w:10,h:10},msg:{transforms:programs},programs};
  const choose=presetPolicy({job,role:'cpu'});
  const other=presetPolicy({job,role:'cpu'});
  const rotated=[programs[2],programs[0],programs[1]];
  const harder={result:{effort:10},base:1};
  for(let turn=0;turn<9;turn++)choose(programs,turn%3,5,1,turn%3===0?harder:null,2,false,false);
  const state=job.group.presetStats.cpu;
  assert.equal(state.arms.get('left').good,3);
  let index=other(rotated,0,10,0,null,0,false,false);
  assert.equal(rotated[index].id,'left');
  for(let t=0;t<100;t++){
    const success=rotated[index].id==='left';
    index=other(rotated,index,10,1,success?harder:null,2,false,false);
  }
  for(const name of ['right','center'])assert(state.arms.get(name).pulls>4);
  assert(state.arms.get('left').pulls>60);
  assert.equal(state.arms.get('right').good,0);
});
