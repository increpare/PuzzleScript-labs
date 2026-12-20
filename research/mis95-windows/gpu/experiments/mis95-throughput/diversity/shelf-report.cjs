'use strict';
const {fs,path,assert,read,hash,data}=require('../search/common.cjs');
const {differsBy}=require('../../mis95-overnight-dec03/board-variety.cjs');
const {chooseWithReplay}=require('./portable.cjs');

async function main(){
  const shelves=[];
  // Also compare the earlier first-eight shelves with all 56 directed
  // substitutions. No additional generation or engine calls.
  const diff=(a,b)=>differsBy(a,b,Math.max(2,Math.ceil(a.w*a.h*.02)));
  for(const record of require('./evidence.json').rows){
    const file=path.join(data('diversity-paired'),record.name+'.json');
    assert.equal(hash(fs.readFileSync(file)),record.sha256);
    const rows=read(file).inspection.first;
    const {indices,replays}=await chooseWithReplay(rows,(board,solution)=>{
      const x=rows.findIndex(r=>r.board===board),y=rows.findIndex(r=>r.solution===solution);
      return !!record.portable.wins[x][y];
    },diff);
    assert.deepEqual(indices,record.portable.choice);
    shelves.push({name:record.name,indices,replays,exhaustive:rows.length*(rows.length-1)});
  }
  console.log('Eight-board shelves',shelves.length,shelves.reduce((n,r)=>n+r.replays,0),shelves.reduce((n,r)=>n+r.exhaustive,0));
  const summary=read(path.join(data('diversity-shelf'),'summary.json'));
  assert.equal(summary.script,hash(fs.readFileSync(path.join(__dirname,'replay-shelf.cjs'))));
  for(const split of ['gallery','holdout','both']){
    const all=summary.results.filter(r=>split==='both'||r.split===split);
    const rows=all.filter(r=>r.pairs>0);
    const sum=f=>rows.reduce((n,r)=>n+f(r),0);
    console.log(split,{total:all.length,quartets:rows.length,pairs:sum(r=>r.pairs),
      affected:sum(r=>+(r.selected.length<4)),distinctInputs:sum(r=>+(r.same===0)),
      further:sum(r=>+(r.also>0)),allDifferentButSubstitute:sum(r=>+(r.same===0&&r.also>0)),
      same:sum(r=>r.same),extra:sum(r=>r.also),oneWay:sum(r=>r.oneWay),near:sum(r=>r.near),
      calls:sum(r=>r.lazyReplays),exhaustive:sum(r=>r.pairs*2),
      sizes:[1,2,3,4].map(k=>sum(r=>+(r.selected.length===k)))});
  }
  if(process.argv.includes('--save'))fs.writeFileSync(path.join(__dirname,'shelf-evidence.json'),
    JSON.stringify({...summary,shelves},null,2)+'\n',{flag:'wx'});
}
main().catch(e=>{console.error(e);process.exitCode=1;});
