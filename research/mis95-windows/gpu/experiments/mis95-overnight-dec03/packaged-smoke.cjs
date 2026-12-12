'use strict';
const {fs,path,product,work,packageDir}=require('./paths.cjs'),Module=require('node:module'),assert=require('node:assert/strict');
const source=path.join(product,'desktop/mis/smoke.cjs'),dir=path.join(work,'packaged-smoke-'+Date.now());
fs.mkdirSync(dir);
let code=fs.readFileSync(source,'utf8');
function once(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
once("const work = path.join(root, 'build/mis-desktop-checks');","const work = "+JSON.stringify(dir)+";");
once("const exe = path.join(root, executable);","const exe = "+JSON.stringify(path.join(packageDir,'mis95.exe'))+";");
once("MIS95_USER_DATA: profile","MIS95_USER_DATA: profile, PUZZLESCRIPT_MIS_USER_DATA: profile");
once("executablePath: exe, args, env","executablePath: exe, args: ['--user-data-dir='+profile,'--crash-dumps-dir='+work,'--disable-crash-reporter',...args], env");
once("spawn(exe, [saved]", "spawn(exe, ['--user-data-dir='+profile,'--crash-dumps-dir='+work,'--disable-crash-reporter',saved]");
const mod=new Module(source,module);mod.filename=source;mod.paths=Module._nodeModulePaths(path.dirname(source));mod._compile(code,source);
