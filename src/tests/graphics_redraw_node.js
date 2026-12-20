#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Draw a small opaque patch per sprite. Patches overlap, so a change of
// layer order or a missing clear is visible in the pixel comparison.
const width = 30, height = 20, cell = 5, stride = 3;
function surface() {
    const pixels = new Uint32Array(width * height * cell * cell);
    return {
        pixels, draws: 0, fills: 0,
        fillRect(x, y, w, h) {
            this.fills++;
            if (this.fillStyle === 'transparent') return;
            const color = parseInt(this.fillStyle.slice(1), 16);
            for (let row = y; row < y + h; row++) {
                const start = row * width * cell + x;
                pixels.fill(color, start, start + w);
            }
        },
        drawImage(sprite, x, y) {
            this.draws++;
            const origin = y * width * cell + x;
            pixels[origin] = sprite.id + 1;
            pixels[origin + 1 + sprite.id % 4] = sprite.id + 1;
        }
    };
}
const actual = surface(), expected = surface(), events = {};
const canvas = {
    width: width * cell, height: height * cell,
    parentNode: { clientWidth: width * cell, clientHeight: height * cell },
    getContext: () => actual,
    addEventListener(name, fn) { events[name] = fn; }
};
const state = {bgcolor: '#012345', fgcolor: '#fff', metadata: {}, objectCount: 67, levels: [{}], glyphOrder: []};
const game = vm.createContext({
    window: { addEventListener() {} }, document: { getElementById: () => canvas },
    state, STRIDE_OBJ: stride, STRIDE_MOV: 1, IDE: false, canOpenEditor: false,
    screenwidth: width, screenheight: height, zoomscreen: false, flickscreen: false, oldflickscreendat: [],
    textMode: false, levelEditorOpened: false, diffToVisualize: null,
    sprites: Array.from({length: state.objectCount}, () => ({})),
    TERMINAL_WIDTH: 1, TERMINAL_HEIGHT: 1, textImages: {}, titleImage: [' ']
});
for (const name of ['bitvec', 'level', 'graphics']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game);
}
const objects = new Int32Array(width * height * stride);
for (let i = 0; i < objects.length; i += stride) objects[i] = 1;
objects[0] |= 1 << 31;
game.level = new game.Level(0, width, height, 1, objects);
game.createSprite = name => ({id: Number(name)});
game.canvasResize();

// Reference the full object-by-object scan used before incremental drawing.
function compare(x = 0, y = 0, w = width, h = height) {
    expected.fillStyle = state.bgcolor;
    expected.fillRect(0, 0, canvas.width, canvas.height);
    expected.draws = 0;
    for (let i = 0; i < w; i++) {
        for (let j = 0; j < h; j++) {
            const mask = game.level.getCell((i + x) * height + j + y);
            for (let id = 0; id < state.objectCount; id++) {
                if (mask.get(id)) expected.drawImage(game.spriteimages[id], i * cell, j * cell);
            }
        }
    }
    assert.deepEqual(actual.pixels, expected.pixels);
    actual.draws = actual.fills = 0;
}
compare();
game.redraw();
assert.equal(actual.draws + actual.fills, 0);
objects[0] = 1;
objects[stride] |= 1 << 31;
game.redraw();
assert.equal(actual.draws, 3);
assert.equal(actual.fills, 2);
compare();
assert.equal(expected.draws, 601);

// Signed high bits, a partly used last word, clearing a cell and undo.
objects[1] = (1 << 31) | 1;
objects[2] = -1;
game.redraw();
compare();
const saved = objects.slice();
objects.fill(0, 0, stride);
game.redraw();
compare();
game.level.objects = saved;
game.redraw();
compare();

// A moving camera can show new cells without changing the level object.
game.screenwidth = 13;
game.screenheight = 8;
game.zoomscreen = true;
game.getPlayerPositions = () => [11 * height + 10];
game.redraw();
compare(5, 6, 13, 8);
game.getPlayerPositions = () => [0];
game.redraw();
compare(0, 0, 13, 8);
game.zoomscreen = false;
game.flickscreen = true;
game.getPlayerPositions = () => [width * height - 1];
game.redraw();
compare(26, 16, 4, 4);
game.canvasResize();
compare();

game.textMode = true;
game.redraw();
game.textMode = false;
game.redraw();
compare();
game.levelEditorOpened = true;
game.screenwidth += 2;
game.screenheight += 2;
game.drawEditorIcons = () => actual.drawImage({id: 99}, 0, 0);
game.redraw();
game.levelEditorOpened = false;
game.screenwidth -= 2;
game.screenheight -= 2;
game.redraw();
compare();

game.Level.prototype.getMovements = () => new game.BitVec(1);
game._o11 = new game.BitVec(stride);
game._o12 = new game.BitVec(stride);
game.glyphHighlightDiff = {id: 98};
game.debug_visualisation_array = [{0: {...game.level, objects}}];
game.diffToVisualize = {...game.level, lineNumber: 1, turnIndex: 0};
game.redraw();
assert.equal(actual.pixels[0], 99);
game.diffToVisualize = null;
game.redraw();
compare();

state.bgcolor = '#112233';
game.redraw();
compare();
game.createSprite = name => ({id: Number(name) + 100});
game.regenSpriteImages();
game.redraw();
compare();
actual.pixels.fill(0);
game.canvasResize(); // Same-size resize also resets the bitmap.
compare();
actual.pixels.fill(0);
events.contextrestored();
compare();
state.bgcolor = 'transparent';
game.redraw();
game.redraw();
assert.equal(actual.fills, 2);
console.log('graphics_redraw_node passed');
