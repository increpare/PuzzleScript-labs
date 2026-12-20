'use strict';
// Select by immutable identity before tuning. No generation outcomes enter the split.
const {fs,path,product,hash,games,sourceOf,assert,save,read,survey,sourcePedro,gallery}=require('./common.cjs');
const clean=s=>(s||'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
const digest=s=>hash(s.replaceAll('\r\n','\n').trim());
const title=s=>s.match(/^\s*title[ \t]+(.+)$/mi)?.[1]?.trim()||'';
function mechanics(s){
  const body=s.replace(/\([^()]*\)/g,' ').replace(/[\t ]+/g,' ').toLowerCase();
  const part=body.split(/^\s*rules\s*$/m)[1]?.split(/^\s*levels\s*$/m)[0]?.replace(/[\s=]/g,'');
  return part?.length>20?hash(part):null;
}
const groups=new Map();
for(const r of survey('wild'))if(r.group!==undefined)groups.set(r.source,r.group);
const protectedGists=new Set(games.map(g=>String(g.gistId)));
const titles=new Set(),texts=new Set(),families=new Set(),rules=new Set();
function exclude(s,...aliases){
  const d=digest(s);texts.add(d);
  if(groups.has(d))families.add(groups.get(d));
  if(mechanics(s))rules.add(mechanics(s));
  for(const name of [title(s),...aliases])if(clean(name))titles.add(clean(name));
}
for(const [f,g] of games.entries())exclude(sourceOf(f),g.title,g.sourceTitle);
const demo=path.join(product,'src/demo');
for(const f of fs.readdirSync(demo).filter(f=>f.endsWith('.txt')))exclude(fs.readFileSync(path.join(demo,f),'utf8'),f.slice(0,-4));
const held=survey('pedro').map(r=>({...r,rank:hash('MIS95 Auto holdout v1/'+r.source)})).sort((a,b)=>a.rank.localeCompare(b.rank));
const keep=[],counts={};
for(const r of held){
  const s=sourcePedro(r.file);assert.equal(digest(s),r.source);
  const family=groups.get(r.source),name=title(s);
  const reason=!r.ok||!r.canWin||!r.medium?'static':protectedGists.has(r.file.slice('PEDROPSI_DATABASE_'.length,-4))?'gist':
    texts.has(r.source)?'source':titles.has(clean(name))?'title':family===undefined?'unknownFamily':
    families.has(family)?'family':rules.has(mechanics(s))?'ruleText':!clean(name)?'untitled':null;
  if(reason){counts[reason]=(counts[reason]||0)+1;continue;}
  keep.push({f:r.i,file:r.file,sha256:hash(s),source:r.source,family,rank:r.rank});
  exclude(s);
}
const split={version:1,total:held.length,counts,available:keep.length,sample:keep.slice(0,72),
  gallery:gallery.map(({f,sha256,level,seed})=>({f,sha256,level,seed})),budgetMs:5000};
const file=path.join(__dirname,'holdout.json');
if(fs.existsSync(file))assert.deepEqual(read(file),split);
else fs.writeFileSync(file,JSON.stringify(split,null,2)+'\n',{flag:'wx'});
console.log(counts,split.available,split.sample.length,hash(JSON.stringify(split)));
