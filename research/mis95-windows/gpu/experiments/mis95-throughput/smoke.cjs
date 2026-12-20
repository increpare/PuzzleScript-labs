'use strict';
const assert=require('node:assert/strict');
const {fs,path,product,root,work,read,verifyBenchmarkHost}=require('../mis95-overnight-dec03/paths.cjs');
const {exclusive}=require('../mis95-overnight-dec03/reserve.cjs');
const {replayReleased}=require('../mis95-overnight-dec03/release-replay.cjs');
const {_electron}=require(require.resolve('playwright',{paths:[product]}));
const profile=path.join(root,'tmp/mis95-throughput','smoke-'+Date.now());
const input=path.join(profile,'generated test.txt');
const source=fs.readFileSync(path.join(work,'authored-holdout/game0.txt'),'utf8');
const env={...process.env,MIS95_USER_DATA:profile,PUZZLESCRIPT_MIS_USER_DATA:profile,MIS95_TEST_HIDDEN:'1'};
for(const k of ['ELECTRON_RUN_AS_NODE','MIS95_DISABLE_CUDA','MIS95_DISABLE_NATIVE','MIS95_NATIVE_EXE'])delete env[k];
const build=process.argv.includes('--search')?'mis95-search-desktop':process.argv.includes('--auto')?'mis95-auto':process.argv.includes('--rules')?'mis95-rules':'mis95-throughput';
const executablePath=path.join(root,'build',build,'win-unpacked/mis95.exe');
const owner=path.join(work,'night-supervisor.json');
const receipt=path.join(profile,'desktop.json');
const info={build,hardware:verifyBenchmarkHost(),pid:process.pid,receipt,until:Date.now()+100000};
async function smoke(){
  const app=await _electron.launch({executablePath,args:[input],env,timeout:20000});
  // On Windows Playwright can launch a wrapper. Bound the actual test
  // process so a hidden dialog cannot keep this supervisor alive.
  const electronPid=await app.evaluate(()=>process.pid);
  const timer=setTimeout(()=>{
    info.expired=true;
    try {process.kill(electronPid);}catch(e){if(e.code!=='ESRCH')throw e;}
  },Math.max(1,info.until-Date.now()));
  try {
    const page=await app.firstWindow(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.waitForFunction(()=>window.misApp?.fileName==='generated test.txt' && document.querySelector('#status-text').textContent.includes('Solvable'),null,{timeout:30000,polling:50});
    if(build==='mis95-auto'||build==='mis95-search-desktop'){
      await page.waitForFunction(()=>misApp.presetId==='auto'&&misApp.presets?.some(p=>p.combined),null,{timeout:12000});
      const first=await page.evaluate(()=>misApp.presets.find(p=>p.combined).id);
      await page.locator('#presets button[data-id="'+first+'"]').click();
      assert(await page.evaluate(()=>misApp.transform===misApp.presets.find(p=>p.combined).text));
      await page.locator('#presets button[data-id="auto"]').click();
      assert.equal(await page.evaluate(()=>misApp.presetId),'auto');
      // Changing a preset dirties the document. Save only the disposable
      // profile copy so shutdown can complete without a hidden modal.
      if(await page.evaluate(()=>misApp.dirty)){
        await page.locator('#save-btn').click();
        await page.waitForFunction(()=>!misApp.dirty,null,{timeout:10000});
      }
    }
    await page.locator('#gen-btn').click();
    await page.waitForFunction(()=>misApp.gen?.interesting>=4 && misApp.cards?.length>=4,null,{timeout:18000,polling:50});
    await page.waitForFunction(async()=> (await misNativeBackend.diagnostics()).backends[0]?.generation.gpu?.gpu_receipts>0,null,{timeout:15000,polling:200});
    await page.waitForFunction(()=>document.querySelectorAll('#cards .card').length>=4,null,{timeout:5000,polling:50});
    const result=await page.evaluate(async()=>{
      const state=misApp, live=(await misNativeBackend.diagnostics()).backends[0].generation;
      const proofs=state.cards.filter(c=>c.result.effort>state.gen.baseEffort).slice(0,8).map(c=>({
        board:{w:c.board.w,h:c.board.h,cells:Array.from(c.board.cells)},solution:c.result.solution}));
      return {proofs,interesting:state.gen.interesting,base:state.gen.baseEffort,controller:live.controller,receipts:live.gpu.gpu_receipts,
        preset:state.presetId,combined:state.presets?.filter(p=>p.combined).map(p=>p.id),repeated:state.gen.certificate?.repeated};
    });
    assert(result.proofs.length>=4 && result.receipts>0 && result.controller.cpu_assessments>0);
    if(build==='mis95-search-desktop')assert(result.repeated&&result.preset==='auto');
    await page.locator('#gen-btn').click();
    await page.waitForFunction(async()=> (await misNativeBackend.diagnostics()).backends.every(b=>b.jobs===0),null,{polling:100,timeout:10000});
    assert.deepEqual(errors,[]);
    const replay=await replayReleased(source,result.proofs);
    console.log('Verified displayed solutions and stopped generation',replay.checked);
    return {...result,replay,errors,stopped:true};
  } finally {try {await app.close();}finally{clearTimeout(timer);}}
}
async function main(){
  fs.mkdirSync(profile);fs.writeFileSync(input,source);
  fs.writeFileSync(owner,JSON.stringify(info),{flag:'wx'});
  const save=()=>fs.writeFileSync(receipt,JSON.stringify(info,null,2));
  try{
    save();
    assert(!fs.existsSync(path.join(work,'gpu-owner.json')));
    await exclusive('isolated packaged smoke',async()=>{
      info.result=await smoke();
      assert(!info.expired,'Desktop failed to close by the cutoff');
      info.passed=true;
      console.log(receipt,info.result.controller,info.result.replay);
    },info.until);
  }catch(e){info.error=String(e);throw e;}
  finally{save();if(read(owner).pid===process.pid)fs.unlinkSync(owner);}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
