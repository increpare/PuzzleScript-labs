'use strict';

// Playwright executes these two functions in the packaged Electron main process.
async function startMainProfile({BrowserWindow}) {
  const {Session}=process.getBuiltinModule('node:inspector');
  const {promisify}=process.getBuiltinModule('node:util');
  const session=new Session();
  session.connect();
  const post=promisify(session.post.bind(session));
  const contents=BrowserWindow.getAllWindows()[0].webContents;
  const original=contents.send;
  const own=Object.getOwnPropertyDescriptor(contents,'send');
  const counters={messages:0,candidates:0,cpu:0,gpu:0,sendMs:0,groups:0,largestGroup:0};
  let pending=null,groupSize=0;
  function finishGroup(){
    pending=null;
    if(groupSize){
      counters.groups++;
      counters.largestGroup=Math.max(counters.largestGroup,groupSize);
      groupSize=0;
    }
  }
  try{
    await post('Profiler.enable');
    await post('Profiler.setSamplingInterval',{interval:1000});
    await post('Profiler.start');
    contents.send=function(channel,event){
      if(channel!=='mis:backend-event')return original.apply(this,arguments);
      counters.messages++;
      groupSize++;
      if(pending===null)pending=setImmediate(finishGroup);
      if(event?.message?.type==='candidate'){
        counters.candidates++;
        if(event.message.role==='cpu')counters.cpu++;
        if(event.message.role==='gpu')counters.gpu++;
      }
      const start=performance.now();
      try{return original.apply(this,arguments);}
      finally{counters.sendMs+=performance.now()-start;}
    };
    globalThis.__mis95StudyMainProfile=async()=>{
      if(own)Object.defineProperty(contents,'send',own);
      else delete contents.send;
      if(pending!==null)clearImmediate(pending);
      finishGroup();
      try{const {profile}=await post('Profiler.stop');return {profile,counters};}
      finally{session.disconnect();delete globalThis.__mis95StudyMainProfile;}
    };
  }catch(error){session.disconnect();throw error;}
}
async function stopMainProfile(){return await globalThis.__mis95StudyMainProfile();}
module.exports={startMainProfile,stopMainProfile};
