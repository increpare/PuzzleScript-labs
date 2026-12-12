'use strict';
const {fs,path,root,work,read}=require('./paths.cjs');
const old=process.env.PS_REFERENCE_RUN||path.join(root,'tmp/mis-generation-review-20261203-1796317807613/timing');
const median=values=>{const s=values.slice().sort((a,b)=>a-b);return (s[(s.length-1)>>1]+s[s.length>>1])/2;};
const families=[];
for(let f=0;f<6;f++){
 const bases=Array.from({length:129},()=>[]);
 for(let t=0;t<3;t++){const row=read(path.join(old,'f'+f+'-native9-native-t'+t,'result.json'));
  for(const j of row.outputs)if(j.top.length)bases[j.jobId].push(j.top[0].result.effort);
 }
 const fallback=Math.ceil(median(bases.filter(b=>b.length).map(median)));
 families.push({family:f,fallback,fromBase:bases.filter(b=>b.length).length,threshold:bases.map(b=>b.length?Math.ceil(median(b)):fallback)});
}
fs.writeFileSync(path.join(work,'thresholds.json'),JSON.stringify(families,null,2));
