'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {createHash} = require('node:crypto');
const {fs,path,product,root,work,read,verifyBenchmarkHost} = require('./paths.cjs');
const original = path.join(product,'release/mis/win-unpacked/resources/app/backend');
const allPatterns=process.argv.includes('--all-patterns');
const baseAnchors=process.argv.includes('--base-anchors');
const singleObject=process.argv.includes('--single-object');
const variant=singleObject?'mis95-single-object':baseAnchors?'mis95-base-anchors':allPatterns?'mis95-word-scan':'mis95-single-cell-masks';
const preview = path.join(root,'build',variant,'win-unpacked/resources/app/backend');
const corePath = 'engine/src/js/mis/mis_core.js';
const releaseCore = require(path.join(original,corePath));
const candidateCore = require(path.join(preview,corePath));

function findIn(dir,cached=false) {
  const file=path.join(dir,corePath), source=fs.readFileSync(file,'utf8');
  const marker='runTransform: runTransform,';
  assert.equal(source.split(marker).length,2);
  const context={module:{exports:{}}};
  const finder=cached?'(b,p,d,s)=>startingPatternMatches(startingAnchors(b,s),b,p,d,s)':'findPatternMatches';
  vm.runInNewContext(source.replace(marker,marker+' testFind: '+finder+','),context);
  return context.module.exports.testFind;
}

function fixedPatterns() {
  const ref=findIn(original), next=findIn(preview,baseAnchors);
  const rng=releaseCore.makeRng(0x5bad198a);
  const terms=[];
  for (const kind of ['object','property','aggregate']) for(const neg of [true,false])
    for (const ids of [[],[0],[1],[31],[1,31],[0,1,31],[32],[63]]) terms.push({kind,neg,ids});
  let cases=0;
  for (const stride of [1,2]) {
    const board={w:7,h:5,cells:Int32Array.from({length:35*stride},()=>(rng()*0x100000000)|0)};
    for (let i=0;i<terms.length;i++) for (let j=0;j<terms.length;j++) {
      const a=terms[i], b=terms[j];
      for (const shape of [[[a,b]],[[a],[b]]]) {
        const dirs=['up','right','down','left'];
        const fixture = [board,shape,dirs,stride];
        assert.equal(JSON.stringify(next(...fixture)),JSON.stringify(ref(...fixture)));
        cases++;
      }
    }
    for(const dirs of [[],['left']]){
      assert.equal(JSON.stringify(next(board,[[]],dirs,stride)),JSON.stringify(ref(board,[[]],dirs,stride)));
      cases++;
    }
    for(let n=2;n<=9;n++)for(const dirs of [['up'],['right','left'],['down','down','right']]){
      for(const termsPerCell of [[],[terms[2]],[terms[1],terms[7]]]){
        const args=[board,Array.from({length:n},()=>termsPerCell),dirs,stride];
        assert.equal(JSON.stringify(next(...args)),JSON.stringify(ref(...args)));
        cases++;
      }
    }
  }
  return cases;
}
function changingInputs() {
  const ref=findIn(original),next=findIn(preview,true);
  const board={w:4,h:3,cells:Int32Array.from([1,0,1,1,0,1,0,1,1,0,1,0])};
  const pattern=[[{kind:'object',neg:false,ids:[0]}]],dirs=['up','right'];
  let cases=0;
  const check=()=>{
    const expected=JSON.stringify(ref(board,pattern,dirs,1));
    const first=next(board,pattern,dirs,1);
    assert.equal(JSON.stringify(first),expected);
    first.reverse();
    assert.equal(JSON.stringify(next(board,pattern,dirs,1)),expected);
    cases++;
  };
  check();board.cells[0]=0;check();board.cells[0]=1;check();
  pattern[0][0].neg=true;check();pattern[0][0].ids[0]=1;check();
  dirs.reverse();check();pattern.push([]);check();
  board.w=3;board.h=4;check();
  for(let i=0;i<12;i++){board.cells[3]=i;check();}
  return cases;
}

function generate(core,model,program,board,seed,mask) {
  const rng=core.makeRng(seed);
  const result=core.runTransform(model,program,board,mask,rng);
  return {cells:result.cells, next:rng()};
}

async function main() {
  const hardware=verifyBenchmarkHost();
  assert.equal(read(path.join(work,'night-supervisor.json')).pid,process.ppid);
  const deadline=Date.parse(process.env.MIS95_STUDY_UNTIL);
  assert(Date.now()+90000<deadline);
  const patterns=fixedPatterns();
  const mutableCases=baseAnchors?changingInputs():undefined;
  const engine=path.join(original,'engine');
  const {WorkerClient}=require(path.join(original,'mis/worker-client.cjs'));
  const compiler=new WorkerClient(path.join(original,'mis/engine-worker.cjs'),{engine});
  const inputs=path.join(work,'authored-holdout');
  const games=read(path.join(inputs,'manifest.json')), rows=[];
  try{
    for(let f=0;f<games.length;f++){
      assert(Date.now()+30000<deadline);
      const game=games[f], board=releaseCore.cloneBoard(game.jobs[0].base);
      const source=fs.readFileSync(path.join(inputs,'game'+f+'.txt'),'utf8');
      const {revision}=await compiler.request({op:'compile',source});
      const {model}=await compiler.request({op:'generation_model',revision});
      const rowsForGame=[], frozen=Uint8Array.from({length:board.w*board.h},(_,i)=>Number(i%4===0));
      const allFrozen=new Uint8Array(frozen.length).fill(1);
      let cases=0;
      for(const preset of releaseCore.derivePresets(model)){
        const program=releaseCore.parseTransform(preset.text,model);
        assert.equal(program.errors.length,0);
        const inputsForPreset=[];
        for(let i=0;i<96;i++){
          const seed=releaseCore.hashString('matcher/'+f+'/'+preset.id+'/'+i);
          const mask=i%3===0?allFrozen:i%3===1?frozen:null;
          const a=generate(releaseCore,model,program,board,seed,mask);
          const b=generate(candidateCore,model,program,board,seed,mask);
          assert.deepEqual(b.cells,a.cells);
          assert.equal(b.next,a.next,'RNG consumption must match through the entire program');
          cases++;
          inputsForPreset.push({seed,mask});
        }
        const batches=[];
        for(let trial=0;trial<4;trial++){
          const order=trial%2===0?[releaseCore,candidateCore]:[candidateCore,releaseCore];
          for(const core of order){
            const start=performance.now();let consumed=0;
            for(const input of inputsForPreset)consumed+=generate(core,model,program,board,input.seed,input.mask).next;
            batches.push({arm:core===releaseCore?'released':'masks',trial,ms:performance.now()-start,consumed});
          }
        }
        assert(batches.every(b=>b.consumed===batches[0].consumed));
        rowsForGame.push({preset:preset.id,cases:inputsForPreset.length,batches});
      }
      rows.push({f,game:game.file,cases,presets:rowsForGame});
      console.log(game.file,cases,'matching authored transformations');
    }
  }finally{await compiler.close();}
  const file=path.join(work,singleObject?'single-object-contract.json':baseAnchors?'base-anchor-contract.json':allPatterns?'word-scan-contract.json':'matcher-contract.json');
  fs.writeFileSync(file+'.tmp',JSON.stringify({passed:true,hardware,patterns,mutableCases,rows,
    sourceHash:createHash('sha256').update(fs.readFileSync(path.join(preview,corePath))).digest('hex')},null,2));
  fs.renameSync(file+'.tmp',file);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
