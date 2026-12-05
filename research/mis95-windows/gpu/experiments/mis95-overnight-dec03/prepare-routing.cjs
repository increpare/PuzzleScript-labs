'use strict';
const assert = require('node:assert/strict');
const { fs, path, previous, work } = require('./paths.cjs');
const dir = path.join(work, 'routing/native');
fs.mkdirSync(dir, { recursive: true });
let source = fs.readFileSync(path.join(previous, 'native/difficulty.cpp'), 'utf8');
const old = 'result.bfsDeferred = options.deferBfs;\n    const SolveAttempt bfs = options.deferBfs ?';
assert.equal(source.split(old).length, 2);
const setting = `static uint64_t inlineBfsCap() {
    static const uint64_t limit = []() -> uint64_t {
        const char* text = std::getenv("MIS95_INLINE_BFS_CAP");
        if (!text) return 0;
        const char* end = text + std::strlen(text);
        uint64_t value = 0;
        const auto result = std::from_chars(text, end, value);
        return result.ec == std::errc{} && result.ptr == end && value <= 1000000 ? value : 0;
    }();
    return limit;
}
`;
source = '#include <charconv>\n#include <cstring>\n#include <cstdlib>\n' + source;
source = source.replace('struct SolveAttempt {', setting + '\nstruct SolveAttempt {');
source = source.replace(old, 'result.bfsDeferred = options.deferBfs && cap > inlineBfsCap();\n    const SolveAttempt bfs = result.bfsDeferred ?');
fs.writeFileSync(path.join(dir, 'difficulty.cpp'), source);
