'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { fs, path, work, root, read } = require('./paths.cjs');
const original = path.join(root, 'build/mis95-adaptive');
const destination = path.join(root, 'build/mis95-routing');
const stage = destination + '.assembling-' + process.pid;
assert(!fs.existsSync(destination), 'Private routing package already exists');
fs.cpSync(original, stage, { recursive: true, errorOnExist: true, force: false });
const backend = path.join(stage, 'win-unpacked/resources/app/backend');
const manifestFile = path.join(backend, 'assets-manifest.json');
const identity = read(path.join(stage, 'identity.json'));
const manifest = read(manifestFile);
const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function write(rel, data) {
  const file = path.join(backend, rel);
  fs.writeFileSync(file, data);
  identity[rel] = manifest.files[rel] = digest(file);
}
write('bin/win32-x64/mis-native-worker.exe', fs.readFileSync(path.join(work, 'routing/native/mis-turn-worker.exe')));
write('mis/gpu-board-projection.cjs', fs.readFileSync(path.join(__dirname, 'gpu-board-projection.cjs')));
const assistantFile = 'mis/gpu-assistant.cjs';
let assistant = fs.readFileSync(path.join(backend, assistantFile), 'utf8').replaceAll('\r\n', '\n');
const insert = '  assert.equal(this.prepared.solver.layerCount,';
assert.equal(assistant.split(insert).length, 2);
assistant = assistant.replace(insert, `  if (process.env.MIS95_LOCAL_GPU_PROJECTION === '1') {
    this.projectBoard = require('./gpu-board-projection.cjs').makeProjector(this.prepared, this.objectMap, this.gpuModel.stride);
  }
` + insert);
// Preserve the packaged worker projection as the control arm.
const begin = assistant.indexOf('  const t=performance.now(),projected=');
const end = assistant.indexOf('  const prepare=performance.now()', begin);
assert(begin > 0 && end > begin);
const old = assistant.slice(begin, end);
assistant = assistant.slice(0, begin) + `  let objects;
  if (this.projectBoard) {
    const start = performance.now();
    objects = this.projectBoard(j.board);
    timing.project_ms = performance.now() - start;
    this.stats.localProjections = (this.stats.localProjections || 0) + 1;
    if (this.stopped(j)) return this.unknown(j,'cancelled_or_deadline');
  } else {
` + old.replace('const objects=Array', 'const stride=this.prepared.solver.stride;objects=Array').replace('.fill(0),stride=this.prepared.solver.stride;', '.fill(0);') + '  }\n' + assistant.slice(end);
write(assistantFile, assistant);
const scoringFile = 'mis/gpu-generation.cjs';
let scoring = fs.readFileSync(path.join(backend, scoringFile), 'utf8');
const completed = 'this.scoreStats.native_full_fallbacks++;return partial;';
assert.equal(scoring.split(completed).length, 2);
scoring = scoring.replace(completed, `this.scoreStats.native_full_fallbacks++;
    if (Number(process.env.MIS95_INLINE_BFS_CAP) >= Math.max(1,partial.expanded+6)) {
      partial.scoring_backend = 'inline-native-bfs';
      this.scoreStats.inlineBfs = (this.scoreStats.inlineBfs || 0) + 1;
    }
    return partial;`);
write(scoringFile, scoring);
for (const [file, hash] of Object.entries(manifest.files)) assert.equal(digest(path.join(backend, file)), hash, file);
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(stage, 'identity.json'), JSON.stringify(identity, null, 2));
fs.renameSync(stage, destination);
console.log(destination);
