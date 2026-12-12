'use strict';
const assert = require('node:assert/strict');

// Compose the original -> MIS solver -> CUDA object maps once per compilation.
// The worker path combines aliases with bitwise OR and omits removed objects.
function makeProjector(prepared, objectMap, gpuStride) {
  const { original, idMap } = prepared;
  const mappings = original.objects.map((object, id) => {
    if (!object || object.layer < 0) return null;
    const solverId = idMap[id];
    assert(Number.isInteger(solverId), 'Missing MIS object provenance');
    const gpuId = solverId < 0 ? -1 : objectMap[solverId];
    assert(solverId < 0 || (Number.isInteger(gpuId) && gpuId >= 0 && gpuId < 32 * gpuStride),
      'Missing GPU object provenance');
    return { layer: object.layer, word: gpuId < 0 ? -1 : gpuId >>> 5, mask: 1 << (gpuId & 31) };
  });
  return function project(board) {
    const { w, h, cells } = board;
    assert(Number.isInteger(w) && w > 0 && Number.isInteger(h) && h > 0 && w * h <= 512,
      'GPU board capacity512 cells');
    assert((Array.isArray(cells) || ArrayBuffer.isView(cells)) && cells.length === w * h * original.stride,
      'MIS board stride');
    const objects = Array(w * h * gpuStride).fill(0);
    const lastTile = new Int32Array(original.layerCount);
    for (let tile = 0; tile < w * h; tile++) {
      for (let word = 0; word < original.stride; word++) {
        const value = cells[tile * original.stride + word];
        assert(Number.isInteger(value) && value >= -2147483648 && value <= 0xffffffff, 'MIS object word');
        let bits = value >>> 0;
        while (bits) {
          const entry = mappings[word * 32 + 31 - Math.clz32(bits & -bits)];
          assert(entry, 'MIS unknown object bit');
          assert(lastTile[entry.layer] !== tile + 1, 'MIS multiple objects in one collision layer');
          lastTile[entry.layer] = tile + 1;
          if (entry.word >= 0) {
            const index = tile * gpuStride + entry.word;
            objects[index] = (objects[index] | entry.mask) >>> 0;
          }
          bits = (bits & (bits - 1)) >>> 0;
        }
      }
    }
    return objects;
  };
}
module.exports = { makeProjector };
