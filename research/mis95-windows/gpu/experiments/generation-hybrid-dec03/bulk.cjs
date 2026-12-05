'use strict';
const {fs,path,root,engine,work,native,host,cuda}=require('./paths.cjs');
const {ExperimentalAssistant,select}=require('./backend.cjs');
const {GpuGeneration}=require(path.join(host,'gpu-generation.cjs')),{GenerationSession}=require(path.join(host,'generation-session.cjs'));
const {FairGeneration}=require(path.join(host,'fair-generation.cjs'));
const key=require.resolve(path.join(root,'gpu/mis/generation-session.cjs'));
class SelectedSession {
 constructor(options){
  select(options.cache,options.compact);
  process.env.PS_EXPERIMENT_GROUP=options.group?'1':'0';
  process.env.PS_EXPERIMENT_CREDIT=options.credit?'1':'0';
  const session=options.gpu?new GpuGeneration({...options,assistantClass:ExperimentalAssistant,gpuOptions:{exe:cuda}}):new GenerationSession(options);
  if(options.nativeScore)session.scoreCandidate=FairGeneration.prototype.scoreCandidate;
  const configure=session.configure.bind(session);
  session.configure=jobs=>{
   for(const j of jobs)j.seed=session.core.hashString('dec03-holdout/'+j.seed);
   return configure(jobs);
  };
  return session;
 }
}
require(key);require.cache[key].exports.GenerationSession=SelectedSession;
const family=+process.argv[2],confirm=process.argv.includes('--confirm'),extra=confirm||process.argv.includes('--followup'),study=confirm?'confirm':extra?'followup':'bulk',out=path.join(work,study+'-f'+family),matrixFile=path.join(work,study+'-matrix-f'+family+'.json');
const modes=confirm?['hybrid-both','hybrid-credit']:extra?['hybrid-both','hybrid-credit','hybrid-group','hybrid-native-score']:['native-control','hybrid-control','hybrid-cache','hybrid-compact','hybrid-both','native-cache'];
const configurations=Object.fromEntries(modes.map(mode=>[mode,{engine,workers:mode.startsWith('hybrid')?7:9,scoreWorkers:2,validation:'native',gridMode:'local',gpuScore:mode.startsWith('hybrid'),cache:['hybrid-cache','hybrid-both','native-cache'].includes(mode),compact:['hybrid-compact','hybrid-both'].includes(mode)}]));
fs.writeFileSync(matrixFile,JSON.stringify(configurations));const rotate=(family*2)%modes.length;
if(extra){
 for(const [name,c] of Object.entries(configurations))Object.assign(c,{cache:true,compact:true,credit:name==='hybrid-credit'||name==='hybrid-group',group:name==='hybrid-group',nativeScore:name==='hybrid-native-score',gpuScore:name!=='hybrid-native-score'});
 fs.writeFileSync(matrixFile,JSON.stringify(configurations));
}
const file=path.join(root,'gpu/mis/generation-bench.cjs');
process.argv=[process.execPath,file,'input='+path.join(root,'gpu/mis/scoring/fixtures/generation'),'engine='+engine,'exe='+native,'matrix='+matrixFile,'out='+out,'families='+family,'modes='+[...modes.slice(rotate),...modes.slice(0,rotate)].join(','),'trials=3','ms=5000'];
require(file);
