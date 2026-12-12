'use strict';
const fs=require('node:fs');
const pause=new Int32Array(new SharedArrayBuffer(4));

// Keep the previous complete file visible while a Windows reader holds it
// without delete sharing. A permanent permissions error still reaches the owner.
function replaceFile(temporary,destination){
  for(let attempt=0;;attempt++){
    try{fs.renameSync(temporary,destination);return;}
    catch(error){
      if(attempt>=12 || !['EPERM','EACCES','EBUSY'].includes(error.code))throw error;
      Atomics.wait(pause,0,0,25*(attempt+1));
    }
  }
}
module.exports={replaceFile};
