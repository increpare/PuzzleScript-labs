'use strict';
// Loads the repository's MIS core, generator and WebAssembly solver in Node (same recipe as src/tests/mis_generator_profile_node.js).
const fs = require('fs'), vm = require('vm'), path = require('path');
module.exports = async function load(repo) {
  const srcDir = path.join(repo, 'src');
  global.window = global;
  global.document = { URL: 'mis://', body: { classList: { contains() { return false; } }, addEventListener() {}, removeEventListener() {} },
    createElement() { return { style: {}, getContext() { return null; } }; }, getElementById() { return null; } };
  const files = ['js/mis/mis_shims.js', 'js/storagewrapper.js', 'js/bitvec.js', 'js/level.js', 'js/languageConstants.js',
    'js/globalVariables.js', 'js/debug.js', 'js/plugin_header_on.js', 'js/font.js', 'js/rng.js', 'js/riffwave.js',
    'js/sfxr.js', 'js/codemirror/stringstream.js', 'js/colorhelpers.js', 'js/colors.js', 'js/engine.js',
    'js/parser.js', 'js/compiler.js', 'js/soundbar.js'];
  let code = '';
  for (const f of files) code += '\n' + fs.readFileSync(path.join(srcDir, f), 'utf8');
  code += '\nmisAfterEngineLoaded();\n' + fs.readFileSync(path.join(srcDir, 'js/mis/mis_core.js'), 'utf8');
  code += '\n' + fs.readFileSync(path.join(srcDir, 'js/mis/mis_generator.js'), 'utf8');
  code += '\nglobal.MISCore = MISCore; global.misCompile = misCompile; global.MISGenerator = MISGenerator;\n';
  vm.runInThisContext(code, { filename: 'mis_combined.js' });
  const MISNative = require(path.join(srcDir, 'js/mis/mis_native.js'));
  const nativeModule = await require(path.join(srcDir, 'js/mis/wasm/mis_native.js'))();
  return {
    open(text) {
      const res = misCompile(text);
      if (!res.ok) throw new Error('game does not compile');
      const model = MISCore.extractModel(text);
      const native = MISNative.create(nativeModule);
      const at = native.attach(text, model);
      if (!at.ok) throw new Error('native attach failed: ' + JSON.stringify(at));
      return { model, native, C: MISCore, G: MISGenerator };
    },
  };
};
