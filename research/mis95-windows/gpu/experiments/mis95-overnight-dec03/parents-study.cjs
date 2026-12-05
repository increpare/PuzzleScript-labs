'use strict';
const assert = require('node:assert/strict');
const { fs, path, work, root } = require('./paths.cjs');
const { exclusive,run }=require('./reserve.cjs');
const { ParentArchive }=require('./parent-archive.cjs');
const until=Date.parse(process.argv[2]);
assert(Number.isFinite(until));
const base={w:4,h:1,cells:new Int32Array(4)};
for(const mode of ['best','diverse']){
  const archive=new ParentArchive(base,mode,[true,false,false,false]);
  const solved={effort:8,refined:true,status:'solved',validated_original:true,solution:[0,1]};
  const board={w:4,h:1,cells:[0,1,0,0]};
  for(const result of [{...solved,validated_original:false},{...solved,refined:false},{...solved,status:'timeout'}])
    archive.observe(board,result,'invalid');
  archive.observe({...board,cells:[1,0,0,0]},solved,'frozen');
  assert.equal(archive.entries.size,0);
  archive.observe(board,solved,'a');board.cells[1]=0;
  assert.deepEqual(Array.from(archive.sample(()=>0).cells),[0,1,0,0]);
  archive.observe({...board,cells:[0,2,0,0]},{...solved,effort:2},'b');
  assert.equal(archive.entries.size,mode==='best'?2:1);
}
async function main(){
  const dir=path.join(work,'parent-study-'+Date.now());fs.mkdirSync(dir);
  await exclusive('GPU generator parent selection',async token=>{
    process.env.MIS95_RESERVATION_TOKEN=token;
    process.env.MIS95_STUDY_UNTIL=new Date(until).toISOString();
    for (const phase of ['parentsPilot','parentsAuthored']){
      if(Date.now()>=until)break;
      if(!fs.existsSync(path.join(work,'desktop-'+phase,'DONE.json')))
        await run(process.execPath,[path.join(__dirname,'desktop-trials.cjs'),phase],path.join(dir,phase+'.log'));
      await run(process.execPath,[path.join(__dirname,'analyze.cjs')],path.join(dir,phase+'-analysis.log'));
    }
  },until);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
