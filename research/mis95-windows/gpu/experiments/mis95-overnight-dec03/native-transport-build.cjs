'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {spawnSync} = require('node:child_process');
const {fs,path,root,product,work,read,verifyBenchmarkHost} = require('./paths.cjs');

const hardware = verifyBenchmarkHost();
assert.equal(read(path.join(work,'night-supervisor.json')).pid, process.ppid);
const deadline = Date.parse(process.env.MIS95_STUDY_UNTIL);
assert(Date.now()+90000 < deadline);
const dir = path.join(work,'native-transport');
fs.mkdirSync(dir,{recursive:true});
const sourcePath = 'native/src/desktop/mis_worker.cpp';
const original = fs.readFileSync(path.join(product,sourcePath),'utf8');
const lines = original.split(/\r?\n/);
const main = lines.findIndex(line=>line.startsWith('int main(){std::cout'));
assert(main>0 && lines[main].includes('while(std::cin.get(c)') && lines[main].endsWith('return 0;'));
const replacement = [
  'int main() {',
  ' std::cin.tie(nullptr); // Each response is explicitly flushed before reading the next request.',
  ' std::cout << std::setprecision(15);',
  ' constexpr std::size_t limit = 1024 * 1024;',
  ' std::vector<char> input(limit + 2); // One extra byte distinguishes an oversized line at EOF.',
  ' for (;;) {',
  "  std::cin.getline(input.data(), static_cast<std::streamsize>(input.size()), '\\n');",
  '  const auto count = std::cin.gcount();',
  '  if (std::cin.bad() || (std::cin.eof() && count == 0)) return 0;',
  '  const bool truncated = std::cin.fail() && !std::cin.eof();',
  '  const auto size = static_cast<std::size_t>(count - (!truncated && !std::cin.eof() ? 1 : 0));',
  '  if (truncated) {',
  '   std::cin.clear();',
  "   std::cin.ignore((std::numeric_limits<std::streamsize>::max)(), '\\n');",
  '  }',
  '  const bool overflow = truncated || size > limit;',
  '  const std::string_view line(input.data(), size);',
  '  std::string id;',
];
const changed = [...lines];
changed.splice(main, 1, ...replacement);
const includes = changed.indexOf('#include <iostream>');
assert(includes>=0);
changed.splice(includes+1, 0, '#include <limits>', '#include <string_view>', '#include <vector>');
const eol = original.includes('\r\n')?'\r\n':'\n';
const modified = changed.join(eol);
const sha = p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const releaseExe = path.join(product,'release/mis/win-unpacked/resources/app/backend/bin/win32-x64/mis-native-worker.exe');
const localLib = path.join(root,'gpu/mis/build-refresh-on-r1/native');
assert.equal(sha(releaseExe),sha(path.join(localLib,'mis-native-worker.exe')));
for (const [variant,contents] of [['control',original],['buffered',modified]]) {
  const dst = path.join(dir,variant);
  fs.mkdirSync(dst,{recursive:true});
  fs.writeFileSync(path.join(dst,'mis_worker.cpp'),contents);
}
const invocation = spawnSync('pwsh.exe',['-NoProfile','-File',
  path.join(__dirname,'build-transport.ps1'),'-Output',dir,'-Product',product,'-Libraries',localLib],
  {cwd:root,windowsHide:true,stdio:'inherit',timeout:85000});
if (invocation.error) throw invocation.error;
assert.equal(invocation.status,0,'Native transport build failed');
const provenance = {hardware, releaseSha256:sha(releaseExe), sourceSha256:sha(path.join(product,sourcePath)),
  nativeLib:sha(path.join(localLib,'puzzlescript_native.lib')), compilerLib:sha(path.join(localLib,'puzzlescript_compiler.lib')),
  variants:Object.fromEntries(['buffered','control'].map(v=>[v,sha(path.join(dir,v,'mis-native-worker.exe'))]))};
fs.writeFileSync(path.join(dir,'build.json'),JSON.stringify(provenance,null,2));
