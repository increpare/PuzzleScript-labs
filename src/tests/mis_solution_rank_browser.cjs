'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

// Exercise the real original-engine worker with eight controlled finalists
// from the built-in block-pushing demo, including duplicate solutions.
async function check(page) {
	const errors = [];
	page.on('pageerror', err => errors.push(err.message));
	page.setDefaultTimeout(15000);
	// Initial preset analysis may replace Auto and clear its previous shelf.
	await page.waitForFunction(() => window.misApp?.recoveryReady && misApp.presetFacts &&
		misApp.model?.names.crate && misApp.model.names.player);
	const select = page.locator('#rank-select');
	assert.equal(await select.inputValue(), 'hard');
	// Use a real same-sized seed. The corner crate can't move, so no
	// solution of the original can preempt this four-way comparison.
	const rules = await page.evaluate(() => misApp.compiledText.split(/\nLEVELS\s*\n=+/i)[0]);
	async function loadSeed(name, row) {
		const text = rules + '\nLEVELS\n=======\n\n' + row + '\n.......'.repeat(6) + '\n';
		await page.locator('#file-input').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
		await page.waitForFunction(n => misApp.fileName === n && misApp.presetFacts &&
			misApp.board?.w === 7 && misApp.board.h === 7, name);
	}
	await loadSeed('blocked.txt', '*..P.O.');
	await page.evaluate(() => {
		const m = misApp.model;
		const directions = [[0, -1], [-1, 0], [0, 1], [1, 0]];
		misApp.cards = [3, 3, 0, 1, 2, 2, 1, 0].map((action, i) => {
			const w = 7, h = 7, cells = new Int32Array(w * h * m.stride);
			const board = { w, h, cells };
			const [dx, dy] = directions[action];
			for (let k = 0; k < w * h; k++) MISCore.placeObject(m, cells, k, m.backgroundId);
			const center = (i === 1 || i >= 5 ? 2 : 3) * h + 3;
			const step = dx * h + dy;
			for (const [name, k] of [['crate', center], ['player', center - step], ['target', center + step]]) {
				MISCore.placeObject(m, cells, k, m.names[name].ids[0]);
			}
			return { key: 'test-' + i, board, levelIndex: misApp.levelIndex, objects: 3, diff: 3,
				keepsStructure: i === 0, result: { status: 'solved', optimal: true, effort: 10 - i, length: 1, solution: [action] } };
		});
	});
	const picks = () => page.locator('.solution-pick').evaluateAll(cards => cards.map(c => c.card.key));
	await select.selectOption('solutions');
	await page.waitForFunction(() => document.querySelectorAll('.solution-pick').length === 4);
	assert.deepEqual(await picks(), ['test-0', 'test-2', 'test-3', 'test-4']);
	assert.equal(await page.locator('#cards .card').count(), 8);
	assert.match(await page.locator('#solution-status').textContent(), /Checked 8/);
	assert.match(await page.locator('.card .label').first().textContent(), /Structure kept/);
	// A replacement proof and a rapid rerank must not move focused controls.
	await page.locator('.solution-pick button').first().focus();
	await page.evaluate(() => {
		misApp.cards[0].result.solution = [0];
		document.querySelector('#rank-select').dispatchEvent(new Event('change'));
	});
	assert.equal(await page.evaluate(() => document.activeElement.closest('.card').card.key), 'test-0');
	await select.focus();
	await page.waitForFunction(() => document.querySelector('#solution-status').textContent.includes('Checked 7'));
	assert.deepEqual(await picks(), ['test-1', 'test-2', 'test-3', 'test-4']);
	await page.locator('.solution-pick .pin-card').first().click();
	await page.mouse.move(1, 1);
	await select.focus();
	await page.waitForFunction(() => document.querySelectorAll('.solution-pick').length === 3);
	assert.equal(await page.locator('.card.pinned.solution-pick').count(), 0);
	await select.selectOption('hard');
	assert.equal(await page.locator('.solution-pick').count(), 0);
	assert(await page.locator('#solution-status').isHidden());
	await page.evaluate(() => { misApp.model.usesRandom = true; });
	await select.selectOption('solutions');
	assert.match(await page.locator('#solution-status').textContent(), /Random rules/);
	assert.equal(await page.locator('.solution-pick').count(), 0);
	await page.evaluate(() => {
		misApp.model.usesRandom = false;
		document.querySelector('#rank-select').dispatchEvent(new Event('change'));
		document.querySelector('#clear-cards').click();
	});
	await page.waitForFunction(() => document.querySelectorAll('#cards .card').length === 1);
	assert(await page.locator('#solution-status').isHidden());
	await loadSeed('original.txt', '..P.*O.');
	await page.waitForFunction(() => document.querySelector('#status-text').textContent.includes('Solvable'));
	const replay = await page.evaluate(() => {
		const steps = [];
		const won = MISCore.validateSolution(misApp.model, misApp.board, [3, 3, 0, 0],
			(cells, step) => steps.push(step));
		return {won, steps};
	});
	assert.deepEqual(replay, {won: true, steps: [0, 1, 2]});
	await page.evaluate(() => {
		const m = misApp.model;
		// The longer path walks back to the original board on move two.
		// The third board can be solved by the original's two right moves.
		misApp.cards = [[0, 28, 35, 3, 4], [24, 22, 21, 0, 2], [21, 28, 35, 3, 1],
			[38, 24, 17, 1, 2]].map(([player, crate, target, action, length], i) => {
			const cells = new Int32Array(49 * m.stride);
			for (let k = 0; k < 49; k++) MISCore.placeObject(m, cells, k, m.backgroundId);
			for (const [name, k] of Object.entries({player, crate, target})) MISCore.placeObject(m, cells, k, m.names[name].ids[0]);
			return { key: 'route-' + i, board: {w: 7, h: 7, cells}, levelIndex: 0, objects: 3, diff: 3,
				result: {status: 'solved', optimal: true, effort: 10 - i, length, solution: Array(length).fill(action)} };
		});
		document.querySelector('#rank-select').dispatchEvent(new Event('change'));
	});
	await page.waitForFunction(() => document.querySelector('#solution-status').textContent.includes('Checked 4'));
	assert.deepEqual(await picks(), ['route-1', 'route-3']);
	assert.deepEqual(await page.locator('#cards .label').allTextContents(),
		['Solution 1', 'Solution 2', 'Similar to original', 'Original at move 2']);
	assert.match(await page.locator('#solution-status').textContent(), /1 reaches the original start/);
	assert.deepEqual(errors, []);
}

async function main() {
	const { serve } = await import('../../scripts/gui95-serve.mjs');
	const { server } = await serve({root: path.resolve(__dirname, '..'), entry: 'mis.html', host: '127.0.0.1', port: 0});
	let browser;
	try {
		browser = await chromium.launch({ channel: 'chrome' });
		const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
		await page.goto('http://127.0.0.1:' + server.address().port + '/mis.html?genWorkers=1');
		await check(page);
		console.log('mis_solution_rank_browser: ok');
	} finally {
		await browser?.close();
		server.close();
	}
}
if (require.main === module) main().catch(err => { console.error(err); process.exitCode = 1; });
module.exports = { check };
