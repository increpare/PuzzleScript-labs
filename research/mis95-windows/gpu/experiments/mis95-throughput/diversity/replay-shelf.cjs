'use strict';
// Reuse the original four saved Search candidates on every comparable title.
// Replay only, with the released unmodified PuzzleScript engine. No generation.
const {fs,path,assert,read,hash,save,supervise,fail,source,product,gallery,data}=require('../search/common.cjs');
const {boardId}=require('../../mis95-overnight-dec03/atlas-trace.cjs');
const {differsBy}=require('../../mis95-overnight-dec03/board-variety.cjs');
const {choose,chooseWithReplay}=require('./portable.cjs');
const {distance}=require('./signature.cjs');
const backend=path.join(product,'release/mis/win-unpacked/resources/app/backend');
const {WorkerClient}=require(path.join(backend,'mis/worker-client.cjs'));
const worker=path.join(backend,'mis/engine-worker.cjs');
const diff=(a,b)=>differsBy(a,b,Math.max(2,Math.ceil(a.w*a.h*.02)));

async function matrix(src,rows){
  const client=new WorkerClient(worker,{engine:path.join(backend,'engine'),validationCache:false});
  try{
    const {revision}=await client.request({op:'compile',source:src});
    const wins=[];
    for(const [i,{board}] of rows.entries()){
      const row=[];
      for(const [j,{solution}] of rows.entries()){
        const {valid}=await client.request({op:'validate',revision,board,solution});
        if(i===j)assert(valid,'Saved witness failed its own board');
        row.push(Number(valid));
      }
      wins.push(row);
    }
    return wins;
  }finally{await client.close();}
}

function score(rows,wins){
  let same=0,also=0,oneWay=0,near=0,pairs=0;
  for(let i=0;i<rows.length;i++)for(let j=0;j<i;j++){
    const a=rows[i],b=rows[j];
    assert(diff(a.board,b.board));
    pairs++;
    const d=distance(a.solution,b.solution);
    if(!d){same++;assert(wins[i][j]&&wins[j][i]);}
    else if(wins[i][j]||wins[j][i]){
      also++;
      if(wins[i][j]!==wins[j][i])oneWay++;
    }else if(d<Math.max(2,Math.ceil(.15*Math.max(a.solution.length,b.solution.length))))near++;
  }
  return {wins,pairs,same,also,oneWay,near,selected:choose(rows,wins,diff)};
}

async function main(){
  assert.equal(process.argv[2],'--archive');
  await supervise('diversity-shelf',5,async({dir,log,until,hardware})=>{
    const engineHash=hash(fs.readFileSync(worker)),script=hash(fs.readFileSync(__filename));
    const groups={gallery,holdout:read(path.join(data('starts'),'eligible.json'))};
    const results=[];
    log({engineHash,script});
    for(const [split,group] of Object.entries(groups))for(const p of group){
      const file=path.join(data(split),p.f+'-0-after.json');
      if(!fs.existsSync(file)){assert.equal(split,'holdout');continue;}
      assert(Date.now()+15000<until,'Cutoff');
      const name=split+'-'+p.f,receipt=path.join(dir,name+'.json'),r=read(file);
      assert(r.passed&&r.sha256===p.sha256&&r.duration===5000&&r.replay.invalid===0);
      assert(r.witnesses.length===0||r.witnesses.length===4);
      const rawHash=hash(fs.readFileSync(file));
      if(!fs.existsSync(receipt)){
        const rows=r.witnesses;
        for(const row of rows)assert.equal(boardId(row.board),row.id);
        const wins=rows.length?await matrix(source(p),rows):[];
        const metrics=score(rows,wins);
        const lazy=await chooseWithReplay(rows,(board,solution)=>{
          const x=rows.findIndex(r=>r.board===board),y=rows.findIndex(r=>r.solution===solution);
          return !!wins[x][y];
        },diff);
        assert.deepEqual(lazy.indices,metrics.selected);
        metrics.lazyReplays=lazy.replays;
        save(receipt,{split,f:p.f,title:p.title,seed:r.seed,ms:r.firstFourMs,rawHash,engineHash,script,hardware,...metrics});
      }
      const result=read(receipt);
      assert(result.engineHash===engineHash&&result.script===script&&result.rawHash===rawHash);
      assert.deepEqual(result.hardware,hardware);
      const {hardware:h,engineHash:e,script:s,...record}=result;
      results.push(record);
      log({name,retained:record.selected.length,identical:record.same,extra:record.also});
    }
    save(path.join(dir,'summary.json'),{hardware,engineHash,script,results});
    console.log('Archived starts',results.length);
  });
}
if(require.main===module)main().catch(fail);
module.exports={score};
