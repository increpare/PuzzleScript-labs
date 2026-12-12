'use strict';
const assert = require('node:assert/strict');
const {fs,path,work} = require('./paths.cjs');
const src=path.join(work,'stage1/gpu'),out=path.join(work,'device-hash/gpu');
fs.cpSync(src,out,{recursive:true});
function change(file,pairs){
  const dest=path.join(out,'cuda',file);let s=fs.readFileSync(dest,'utf8').replaceAll('\r\n','\n');
  for(const [a,b] of pairs){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b);}
  fs.writeFileSync(dest,s);
}
change('production-service.cu',[
  ['layout.parallel_io=io && std::string(io)=="parallel-hash"?2u:',
   'layout.parallel_io=io && std::string(io)=="root-delta"?4u:io && std::string(io)=="fused-board"?3u:io && std::string(io)=="parallel-hash"?2u:']
]);
change('device-search.cuh',[
  ['__global__ void pack_warp(',`__device__ inline uint64_t board_hash_term(u32 index, u32 value) {
    uint64_t v = (uint64_t(index) << 32) | value;
    v ^= v >> 30; v *= 0xbf58476d1ce4e5b9ull;
    v ^= v >> 27; v *= 0x94d049bb133111ebull;
    return v ^ (v >> 31);
}
__global__ void pack_warp(`],
  ['    bool valid = true;\n    const bool check = layout.compact_nodes',
   '    uint64_t boardHash = 0;\n    const bool fused = layout.compact_nodes && layout.parallel_io >= 3;\n    bool valid = true;\n    const bool check = layout.compact_nodes'],
  ['        key[72+j] = state[layout.BOARD+j];',`        const u32 value = state[layout.BOARD+j];
        key[72+j] = value;
        // The pristine root is fixed for the lifetime of this query's visited table.
        // A collision still compares the complete stored state. Every transient
        // key is materialized in full, including wins and AGAIN continuations.
        if (fused && (layout.parallel_io == 3 || value != root[72+j]))
            boardHash ^= board_hash_term(j, value);`],
  ['    if (layout.parallel_io == 1) {',`    if (fused) {
        if (tid < 8) boardHash ^= board_hash_term(os + tid, key[tid]);
        for (int offset=16; offset>0; offset/=2)
            boardHash ^= __shfl_down_sync(0xffffffffu,boardHash,offset);
        if (tid == 0) hashes[task] = boardHash & mask;
        return;
    }
    if (layout.parallel_io == 1) {`]
]);
