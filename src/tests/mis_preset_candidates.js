'use strict';

// Candidate transform presets for MIS95, beyond the ones the app derives today
// (MISCore.derivePresets with the workers' preset facts). A research module:
// src/tests/mis_preset_candidates_node.js runs every family on the generator
// benchmark levels to see which are worth a button.
//
//   ruleRelations(report)   what the rules do between objects, from the static
//                           analysis report (ps_tagged rules): who pushes or
//                           pulls whom, which object a rule turns into which,
//                           which two it reads side by side, and which two it
//                           removes together.
//   candidates(C, model, facts, relations)
//                           every preset to test: the app's own (family names
//                           from their ids) and the new families (ids `x-...`).
//
// Each entry: { id, family, label, text, isNew }.

const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };

// Names are lower case, as MISCore's model.names has them.
function ruleRelations(report) {
	const pushes = new Map(), changes = new Map(), beside = new Map(), used = new Map();
	const lower = name => String(name).toLowerCase();
	const keyOf = term => term.expanded_objects.slice().sort().join('\u0000');
	const present = cell => (cell || []).filter(term => term.kind === 'present');
	for (const section of report.ps_tagged.rule_sections) {
		for (const group of section.groups) {
			for (const rule of group.rules) {
				if (!rule.tags.solver_state_active) continue;
				// Two different objects one rule removes together (a key and its door).
				const gone = new Set();
				for (let row = 0; row < rule.lhs.length; row++) {
					const L = rule.lhs[row] || [], R = (rule.rhs || [])[row] || [];
					for (let c = 0; c < L.length; c++) {
						for (const t of present(L[c])) {
							if (t.expanded_objects.length === 1 && !present(R[c]).some(u => u.expanded_objects.indexOf(t.expanded_objects[0]) >= 0)) gone.add(lower(t.expanded_objects[0]));
						}
					}
				}
				if (gone.size === 2) { const pair = Array.from(gone).sort(); used.set(pair.join('>'), pair); }
				for (let row = 0; row < rule.lhs.length; row++) {
					const L = rule.lhs[row] || [], R = (rule.rhs || [])[row] || [];
					for (let c = 0; c < L.length; c++) {
						// A rule turns one object into another in place.
						const lp = present(L[c]), rp = present(R[c]);
						const removed = lp.filter(t => !rp.some(u => keyOf(u) === keyOf(t)));
						const added = rp.filter(t => !lp.some(u => keyOf(u) === keyOf(t)));
						if (removed.length === 1 && added.length === 1 && added[0].expanded_objects.length === 1) {
							for (const from of removed[0].expanded_objects) {
								const to = added[0].expanded_objects[0];
								if (from !== to) changes.set(lower(from) + '>' + lower(to), { from: lower(from), to: lower(to) });
							}
						}
						// One object's movement is handed to its neighbour.
						for (const d of [-1, 1]) {
							const k = c + d;
							if (k < 0 || k >= L.length) continue;
							// Two objects a rule reads side by side.
							if (d === 1) {
								for (const x of lp) for (const y of present(L[k])) {
									if (x.expanded_objects.length > 4 || y.expanded_objects.length > 4) continue;
									for (const a of x.expanded_objects) for (const b of y.expanded_objects) {
										if (a === b) continue;
										const pair = [lower(a), lower(b)].sort();
										beside.set(pair.join('>'), pair);
									}
								}
							}
							for (const mover of lp) {
								if (!OPPOSITE[mover.movement]) continue;
								for (const pushed of present(L[k])) {
									if (pushed.movement) continue;
									const after = present(R[k]).find(u => keyOf(u) === keyOf(pushed));
									if (!after || after.movement !== mover.movement) continue;
									const toward = (k > c && mover.movement === rule.direction) || (k < c && mover.movement === OPPOSITE[rule.direction]);
									for (const by of mover.expanded_objects) {
										for (const obj of pushed.expanded_objects) {
											const kind = toward ? 'push' : 'pull';
											pushes.set(lower(by) + '>' + lower(obj) + ':' + kind, { by: lower(by), obj: lower(obj), kind });
										}
									}
								}
							}
						}
					}
				}
			}
		}
	}
	return { pushes: Array.from(pushes.values()), changes: Array.from(changes.values()), beside: Array.from(beside.values()), used: Array.from(used.values()) };
}

// The app's presets, by family.
function familyOfExisting(id, ids) {
	if (id === 'move') return 'shuffle-all';
	if (id === 'mix') return 'mix';
	if (id === 'teleport-player') return 'jump-player';
	let m;
	if ((m = /^move-(\d+)$/.exec(id))) return 'shuffle-one';
	if (/^teleport-\d+$/.test(id)) return 'jump-mover';
	if (/^mover-\d+$/.test(id)) return 'addremove-mover';
	if (/^walls-\d+$/.test(id)) return 'addremove-fixture';
	if ((m = /^(add|remove)-(\d+)$/.exec(id))) return m[1] + (ids.has('mover-' + m[2]) ? '-mover' : '-fixture');
	if (/^(add|remove)-no-/.test(id)) return id.split('-')[0] + '-no';
	if (/^no-/.test(id)) return 'addremove-no';
	if (/^goal-/.test(id)) return 'jump-goal';
	if (/^pair-/.test(id)) return 'pair-swap';
	if (/^backward-/.test(id)) return 'backward';
	if (/^recolor-/.test(id)) return 'recolor';
	if (/^swap-/.test(id)) return 'swap-kinds';
	return 'other';
}

function candidates(C, model, facts, relations) {
	const existing = C.derivePresets(model, facts);
	const ids = new Set(existing.map(p => p.id));
	const out = existing.map(p => ({ id: p.id, family: familyOfExisting(p.id, ids), label: p.label, text: p.text, isNew: false }));
	const add = (id, family, label, text) => { out.push({ id, family, label, text: text + '\n', isNew: true }); };

	// The same sorting of objects as MISCore's analysedPresets.
	const disp = id => model.objects[id].display;
	const layerOf = id => model.objects[id].layer;
	const fact = id => facts.objects[model.objects[id].name.toLowerCase()] || {};
	const article = s => (/^[aeiou]/i.test(s) ? 'an ' : 'a ');
	const propName = n => (model.caseNames && model.caseNames[n]) || n.charAt(0).toUpperCase() + n.slice(1);
	const alts = lines => lines.join('\nor ');
	const counts = new Array(model.objectCount).fill(0);
	model.levels.forEach((lv) => {
		const b = lv.board;
		if (!b) return;
		for (let t = 0; t < b.w * b.h; t++) for (let id = 0; id < model.objectCount; id++) if (C.hasBit(b.cells, t, id, model.stride)) counts[id]++;
	});
	const isPlayer = id => model.playerIds.indexOf(id) >= 0;
	const authored = (id) => { const o = model.objects[id]; return !!o && counts[id] > 0 && o.layer !== model.backgroundLayer && !fact(id).cosmetic; };
	const allIds = model.objects.filter(Boolean).map(o => o.id);
	const winIds = {};
	model.winText.forEach((w) => { [w.a, w.b].forEach((n) => { const r = n && model.names[n]; if (r) r.ids.forEach((id) => { winIds[id] = true; }); }); });
	const players = model.playerIds.filter(id => counts[id] > 0);
	const movers = allIds.filter(id => authored(id) && !isPlayer(id) && fact(id).moves);
	const fixtures = allIds.filter(id => authored(id) && !isPlayer(id) && !fact(id).moves && !winIds[id]);
	const moverLayers = {};
	players.concat(movers).forEach((id) => { moverLayers[layerOf(id)] = true; });
	const blockers = fixtures.filter(id => moverLayers[layerOf(id)] || fact(id).static);
	const isGoal = id => winIds[id] && !fact(id).moves && !isPlayer(id);
	const otherLayer = layer => id => layerOf(id) !== layer;
	const spotIds = (id) => {
		const layer = layerOf(id);
		let list = model.layerObjects[layer].concat(blockers.filter(otherLayer(layer)));
		if (!isGoal(id)) list = list.concat(model.playerIds.concat(movers).filter(otherLayer(layer)));
		if (fixtures.indexOf(id) >= 0) list = list.concat(allIds.filter(x => isGoal(x) && layerOf(x) !== layer));
		return list;
	};
	const cell = (list) => { const seen = {}; return list.filter((id) => { if (seen[id]) return false; seen[id] = true; return true; }).map(id => 'no ' + disp(id)).join(' '); };
	const spot = id => cell(spotIds(id));
	const place = id => '[ ' + spot(id) + ' ] -> [ ' + disp(id) + ' ]';
	const jump = id => '[ ' + disp(id) + ' ] [ ' + spot(id) + ' ] -> [ ] [ ' + disp(id) + ' ]';
	const slide = id => '[ ' + disp(id) + ' | ' + spot(id) + ' ] -> [ | ' + disp(id) + ' ]';
	const freeOn = layer => cell(model.layerObjects[layer]);
	const moving = players.concat(movers);
	const cap = (list, n) => list.slice(0, n);

	// Gentler slides: the app's Shuffle movers makes 12 at once.
	if (moving.length) {
		add('x-nudge', 'nudge-all', 'Nudge movers', '(slide one to three of the player and movable objects one step)\nchoose 1-3 ' + alts(moving.map(slide)));
		add('x-step', 'step-all', 'One step', '(slide the player or one movable object one step)\nchoose 1 ' + alts(moving.map(slide)));
	}
	// One at a time: the app's Add and Remove make 1-3 (movers) or 2-6 (fixtures).
	movers.forEach((id) => {
		add('x-add1-' + id, 'add1-mover', 'Add one ' + disp(id), '(add one ' + disp(id) + ')\nchoose 1 ' + place(id));
		add('x-rem1-' + id, 'rem1-mover', 'Remove one ' + disp(id), '(remove one ' + disp(id) + ')\nchoose 1 [ ' + disp(id) + ' ] -> [ ]');
	});

	// Fixtures, grouped as the app groups them (interchangeable ones together).
	const parent = {};
	const find = (id) => { while (parent[id] !== id) id = parent[id]; return id; };
	fixtures.forEach((id) => { parent[id] = id; });
	(facts.interchangeable || []).forEach((group) => {
		const list = group.map((n) => { const r = model.names[n]; return r && r.kind === 'object' ? r.ids[0] : -1; }).filter(id => parent[id] !== undefined);
		for (let i = 1; i < list.length; i++) if (layerOf(list[i]) === layerOf(list[0])) parent[find(list[i])] = find(list[0]);
	});
	const groups = {};
	fixtures.forEach((id) => { const root = find(id); (groups[root] = groups[root] || []).push(id); });
	Object.keys(groups).map(k => groups[k]).sort((a, b) => a[0] - b[0]).forEach((members) => {
		const key = members[0], layer = layerOf(key);
		const common = members.slice().sort((a, b) => counts[b] - counts[a] || a - b)[0];
		const name = members.length === 1 ? disp(key) : disp(common) + ' (' + members.length + ' kinds)';
		const some = cap(members, 6);
		const neighbours = cell(fixtures.filter(id => layerOf(id) === layer));
		add('x-fadd1-' + key, 'add1-fixture', 'Add one ' + name, '(add one ' + name + ')\nchoose 1 ' + place(common));
		add('x-frem1-' + key, 'rem1-fixture', 'Remove one ' + name, '(remove one ' + name + ')\nchoose 1 ' + alts(some.map(id => '[ ' + disp(id) + ' ] -> [ ]')));
		add('x-far3-' + key, 'addremove-fixture-some', 'Add/remove a few ' + name, '(remove or add two to four ' + name + ')\nchoose 2-4 ' +
			alts(some.map(id => 'option ' + +(0.5 / some.length).toFixed(3) + ' [ ' + disp(id) + ' ] -> [ ]').concat(['option 0.5 ' + place(common)])));
		add('x-fslide-' + key, 'nudge-fixture', 'Nudge ' + article(name) + name, '(slide one to three ' + name + ' one step)\nchoose 1-3 ' + alts(some.map(slide)));
		add('x-fjump-' + key, 'jump-fixture', 'Move ' + article(name) + name, '(move one or two ' + name + ' to a random free cell)\nchoose 1-2 ' + alts(some.map(jump)));
		add('x-grow-' + key, 'grow-fixture', 'Thicken ' + name, '(put ' + name + ' next to one that is there)\nchoose 1-3 ' +
			alts(some.map(id => '[ ' + disp(id) + ' | ' + spot(common) + ' ] -> [ ' + disp(id) + ' | ' + disp(common) + ' ]')));
		add('x-erode-' + key, 'erode-fixture', 'Erode ' + name, '(remove ' + name + ' that borders open space)\nchoose 1-3 ' +
			alts(some.map(id => '[ ' + disp(id) + ' | ' + neighbours + ' ] -> [ | ]')));
	});

	// Goals: one step instead of anywhere.
	const seenGoals = {};
	model.winText.forEach((w) => {
		[w.a, w.b].forEach((n) => {
			const r = n && model.names[n];
			if (!r) return;
			const members = r.ids.filter(id => counts[id] > 0 && isGoal(id));
			const key = members.join(',');
			if (!members.length || seenGoals[key]) return;
			seenGoals[key] = true;
			const N = r.kind === 'object' ? disp(r.ids[0]) : propName(n);
			add('x-gslide-' + n, 'nudge-goal', 'Nudge ' + article(N) + N, '(slide one or two ' + N + ' one step)\nchoose 1-2 ' + alts(cap(members, 6).map(slide)));
		});
	});

	// `all/some A on B`: one more pair, one fewer, and movers on or off goals.
	model.winText.forEach((w) => {
		const ra = model.names[w.a], rb = w.b ? model.names[w.b] : null;
		if (w.quant === 'no' || !ra || !rb || ra.kind !== 'object' || rb.kind !== 'object') return;
		const a = ra.ids[0], b = rb.ids[0];
		if (!counts[a] || !counts[b] || a === b) return;
		const A = disp(a), B = disp(b), tag = w.a + '-' + w.b;
		add('x-pairadd-' + tag, 'pair-add', 'Add ' + article(A) + A + '/' + B + ' pair', '(add one ' + A + ' and one ' + B + ')\nchoose 1 [ ' +
			cell(spotIds(a).concat(model.layerObjects[layerOf(b)])) + ' ] [ ' + cell(spotIds(b).concat(model.layerObjects[layerOf(a)])) + ' ] -> [ ' + A + ' ] [ ' + B + ' ]');
		add('x-pairdel-' + tag, 'pair-remove', 'Remove ' + article(A) + A + '/' + B + ' pair', '(remove one ' + A + ' and one ' + B + ')\nchoose 1 [ ' + A + ' ] [ ' + B + ' ] -> [ ] [ ]');
		const aMoves = movers.indexOf(a) >= 0, bMoves = movers.indexOf(b) >= 0;
		if (aMoves === bMoves || layerOf(a) === layerOf(b)) return;
		const m = aMoves ? a : b, g = aMoves ? b : a, M = disp(m), G = disp(g);
		add('x-offgoal-' + tag, 'off-goal', 'Take ' + article(M) + M + ' off its ' + G, '(move one ' + M + ' that is on ' + article(G) + G + ' to a free cell)\nchoose 1 [ ' + M + ' ' + G + ' ] [ ' +
			spot(m) + ' no ' + G + ' ] -> [ ' + G + ' ] [ ' + M + ' ]');
		add('x-ongoal-' + tag, 'on-goal', 'Put ' + article(M) + M + ' on ' + article(G) + G, '(move one ' + M + ' onto a free ' + G + ')\nchoose 1 [ ' + M + ' no ' + G + ' ] [ ' +
			G + ' ' + freeOn(layerOf(m)) + ' ] -> [ ] [ ' + G + ' ' + M + ' ]');
	});

	// Two movers trade places; a mover trades places with the fixture beside it.
	const moverPairs = [];
	for (let i = 0; i < moving.length; i++) {
		for (let j = i + 1; j < moving.length; j++) {
			if (layerOf(moving[i]) === layerOf(moving[j])) moverPairs.push('[ ' + disp(moving[i]) + ' ] [ ' + disp(moving[j]) + ' ] -> [ ' + disp(moving[j]) + ' ] [ ' + disp(moving[i]) + ' ]');
		}
	}
	if (moverPairs.length) add('x-swapmv', 'swap-movers', 'Swap two movers', '(two different movers trade places)\nchoose 1 ' + alts(cap(moverPairs, 12)));
	const besides = [], toFixture = [], toMover = [];
	moving.forEach((m) => {
		fixtures.filter(f => layerOf(f) === layerOf(m)).forEach((f) => {
			besides.push('[ ' + disp(m) + ' | ' + disp(f) + ' ] -> [ ' + disp(f) + ' | ' + disp(m) + ' ]');
			if (isPlayer(m)) return;
			toFixture.push('[ ' + disp(m) + ' ] -> [ ' + disp(f) + ' ]');
			toMover.push('[ ' + disp(f) + ' ] -> [ ' + disp(m) + ' ]');
		});
	});
	if (besides.length) add('x-swapmf', 'swap-mover-fixture', 'Swap a mover with the fixture beside it', '(a mover and a neighbouring fixture trade places)\nchoose 1-2 ' + alts(cap(besides, 12)));
	if (toFixture.length) {
		add('x-m2f', 'mover-to-fixture', 'Turn a mover into a fixture', '(replace one mover with a fixture)\nchoose 1 ' + alts(cap(toFixture, 8)));
		add('x-f2m', 'fixture-to-mover', 'Turn a fixture into a mover', '(replace one fixture with a mover)\nchoose 1 ' + alts(cap(toMover, 8)));
	}

	// What the rules push or pull: walk the player and push (play forward) or
	// pull (play backward) from the level as it is.
	const idOf = (n) => { const r = model.names[n]; return r && r.kind === 'object' ? r.ids[0] : -1; };
	const pulls = [], pushing = [], near = [];
	players.forEach((p) => {
		const P = disp(p);
		const pushed = [];
		relations.pushes.forEach((rel) => {
			const o = idOf(rel.obj);
			if (idOf(rel.by) !== p || o < 0 || !authored(o) || isPlayer(o) || pushed.indexOf(o) >= 0) return;
			pushed.push(o);
		});
		cap(pushed, 6).forEach((o) => {
			const O = disp(o), cross = layerOf(o) !== layerOf(p);
			pulls.push('[ ' + spot(p) + ' | ' + P + (cross ? ' ' + freeOn(layerOf(o)) : '') + ' | ' + O + ' ] -> [ ' + P + ' | ' + O + ' | ]');
			pushing.push('[ ' + P + ' | ' + O + (cross ? ' ' + freeOn(layerOf(p)) : '') + ' | ' + spot(o) + ' ] -> [ | ' + P + ' | ' + O + ' ]');
			near.push('[ ' + P + ' ] [ ' + O + ' | ' + spot(p) + ' ] -> [ ] [ ' + O + ' | ' + P + ' ]');
		});
		if (pushed.length) { const walk = slide(p); pulls.push(walk); pushing.push(walk); }
	});
	if (pulls.length) {
		add('x-pull', 'walk-pull', 'Pull from here', '(walk the player from the level as it is, pulling what it pushes: play backward)\nchoose 3-8 ' + alts(pulls));
		add('x-push', 'walk-push', 'Push from here', '(walk the player from the level as it is, pushing: play forward)\nchoose 3-8 ' + alts(pushing));
		add('x-near', 'player-near', 'Move the Player next to something it pushes', '(put the player beside an object it pushes)\nchoose 1 ' + alts(near));
	}

	// What the rules read side by side: put a mover beside its partner.
	const together = [];
	(relations.beside || []).forEach((pair) => {
		[[pair[0], pair[1]], [pair[1], pair[0]]].forEach((ab) => {
			const a = idOf(ab[0]), b = idOf(ab[1]);
			if (a < 0 || b < 0 || moving.indexOf(a) < 0 || !counts[b] || layerOf(b) === model.backgroundLayer || fact(b).cosmetic) return;
			together.push('[ ' + disp(a) + ' ] [ ' + disp(b) + ' | ' + spot(a) + ' ] -> [ ] [ ' + disp(b) + ' | ' + disp(a) + ' ]');
		});
	});
	if (together.length) add('x-beside', 'bring-together', 'Put a mover beside its partner', '(move the player or a movable object next to something a rule reads beside it)\nchoose 1 ' + alts(cap(together, 10)));

	// A small step of several kinds at once (the app's mix makes many of each).
	const light = [];
	if (players.length) light.push('choose 0-1 ' + alts(players.map(jump)));
	if (moving.length) light.push('choose 0-2 ' + alts(moving.map(slide)));
	Object.keys(groups).map(k => groups[k]).sort((a, b) => a[0] - b[0]).slice(0, 3).forEach((members) => {
		const common = members.slice().sort((a, b) => counts[b] - counts[a] || a - b)[0];
		light.push('choose 0-1 ' + alts(cap(members, 6).map(id => '[ ' + disp(id) + ' ] -> [ ]').concat([place(common)])));
	});
	if (light.length > 1) add('x-light', 'light-mix', 'A little of everything', '(at most one or two small changes of each kind)\n' + light.join('\n'));
	// The same with the two kinds of change that made the hardest boards: one more mover, a goal moved.
	const light2 = light.slice();
	if (movers.length) light2.push('choose 0-1 ' + alts(cap(movers, 12).map(place)));
	const goalIds = allIds.filter(id => counts[id] > 0 && isGoal(id));
	if (goalIds.length) light2.push('choose 0-1 ' + alts(cap(goalIds, 8).map(jump)));
	if (light2.length > light.length && light.length > 1) add('x-light2', 'light-mix-more', 'A little of everything, and more of it', '(at most one or two small changes of each kind, a mover added, a goal moved)\n' + light2.join('\n'));

	// Two objects a rule uses up together: one more of each.
	const usedUp = [];
	(relations.used || []).forEach((pair) => {
		const a = idOf(pair[0]), b = idOf(pair[1]);
		if (a < 0 || b < 0 || !authored(a) || !authored(b) || isPlayer(a) || isPlayer(b)) return;
		usedUp.push('[ ' + cell(spotIds(a).concat(model.layerObjects[layerOf(b)])) + ' ] [ ' + cell(spotIds(b).concat(model.layerObjects[layerOf(a)])) + ' ] -> [ ' + disp(a) + ' ] [ ' + disp(b) + ' ]');
	});
	if (usedUp.length) add('x-usedup', 'used-pair-add', 'Add a pair the rules use up', '(add one each of two objects a rule removes together)\nchoose 1 ' + alts(cap(usedUp, 8)));

	// Any kind at once, where the app has one button per kind.
	if (movers.length > 1) {
		add('x-jump-any', 'jump-any-mover', 'Move a mover', '(move one movable object, of any kind, to a random free cell)\nchoose 1 ' + alts(cap(movers, 12).map(jump)));
		add('x-add1-any', 'add1-any-mover', 'Add one mover', '(add one movable object of any kind)\nchoose 1 ' + alts(cap(movers, 12).map(place)));
		add('x-rem1-any', 'rem1-any-mover', 'Remove one mover', '(remove one movable object of any kind)\nchoose 1 ' + alts(cap(movers, 12).map(id => '[ ' + disp(id) + ' ] -> [ ]')));
	}
	const groupList = Object.keys(groups).map(k => groups[k]).sort((a, b) => a[0] - b[0]);
	if (groupList.length > 1) {
		const commons = cap(groupList, 12).map(members => members.slice().sort((a, b) => counts[b] - counts[a] || a - b)[0]);
		const every = cap([].concat.apply([], groupList), 16);
		add('x-fadd1-any', 'add1-any-fixture', 'Add one fixture', '(add one fixture of any kind)\nchoose 1 ' + alts(commons.map(place)));
		add('x-frem1-any', 'rem1-any-fixture', 'Remove one fixture', '(remove one fixture of any kind)\nchoose 1 ' + alts(every.map(id => '[ ' + disp(id) + ' ] -> [ ]')));
		add('x-fjump-any', 'jump-any-fixture', 'Move a fixture', '(move one fixture of any kind to a random free cell)\nchoose 1 ' + alts(every.map(jump)));
	}
	// One preset per family whatever the number of kinds, at the app's doses
	// (for a short Auto list that needs no choice of kind).
	if (movers.length) add('x-any-addmover', 'any-add-mover', 'Add movers', '(add one to three movable objects of any kind)\nchoose 1-3 ' + alts(cap(movers, 12).map(place)));
	if (groupList.length) {
		const commons = cap(groupList, 12).map(members => members.slice().sort((a, b) => counts[b] - counts[a] || a - b)[0]);
		const every = cap([].concat.apply([], groupList), 16);
		const removes = every.map(id => 'option ' + +(0.4 / every.length).toFixed(3) + ' [ ' + disp(id) + ' ] -> [ ]');
		const places = commons.map(id => 'option ' + +(0.6 / commons.length).toFixed(3) + ' ' + place(id));
		add('x-any-farem', 'any-addremove-fixture', 'Add/remove fixtures', '(randomly remove or add fixtures of any kind)\nchoose 8 ' + alts(removes.concat(places)));
		add('x-any-fremove', 'any-remove-fixture', 'Remove fixtures', '(remove a few fixtures of any kind)\nchoose 2-6 ' + alts(every.map(id => '[ ' + disp(id) + ' ] -> [ ]')));
	}
	const anyGoals = allIds.filter(id => counts[id] > 0 && isGoal(id));
	if (anyGoals.length) add('x-any-goal', 'any-jump-goal', 'Move a goal', '(move one goal of any kind to a random free cell)\nchoose 1 ' + alts(cap(anyGoals, 12).map(jump)));

	// The two best-earning moves together: the player anywhere, then a nudge.
	if (players.length && movers.length) {
		add('x-pjn', 'player-and-nudge', 'Move the Player and nudge a mover', '(move the player to a random free cell and slide one or two movable objects one step)\nchoose 1 ' + alts(players.map(jump)) + '\nchoose 1-2 ' + alts(movers.map(slide)));
	}
	// A dose between One step / Nudge (1-3) and the app's Shuffle (12).
	if (moving.length) add('x-shuffle5', 'shuffle-some', 'Shuffle movers a little', '(slide the player and movable objects around, four to six steps)\nchoose 4-6 ' + alts(moving.map(slide)));

	// What a rule turns into what: make that change in the level. Pairs the
	// app's Change buttons already cover are left out.
	const covered = {};
	existing.forEach((p) => {
		if (!/^recolor-/.test(p.id)) return;
		const re = /\[ (\S+) \] -> \[ (\S+) \]/g;
		let m;
		while ((m = re.exec(p.text))) covered[m[1].toLowerCase() + '>' + m[2].toLowerCase()] = true;
	});
	const same = {};
	(facts.interchangeable || []).forEach((group, i) => { group.forEach((n) => { same[n] = i + 1; }); });
	const kept = [], made = [];
	relations.changes.forEach((ch) => {
		const from = idOf(ch.from), to = idOf(ch.to);
		if (from < 0 || to < 0 || isPlayer(from) || isPlayer(to) || layerOf(from) !== layerOf(to) || layerOf(from) === model.backgroundLayer) return;
		if (!authored(from) || fact(to).cosmetic || (same[ch.from] && same[ch.from] === same[ch.to])) return;
		const line = '[ ' + disp(from) + ' ] -> [ ' + disp(to) + ' ]';
		if (counts[to] > 0) { if (!covered[ch.from + '>' + ch.to]) kept.push(line); } else made.push(line);
	});
	if (kept.length) add('x-toggle', 'rule-change', 'Make a change the rules make', '(turn one object into another, as a rule does)\nchoose 1 ' + alts(cap(kept, 8)));
	if (made.length) add('x-toggle-made', 'rule-change-made', 'Make a change the rules make (to a state no level starts with)', '(turn one object into a state only rules make)\nchoose 1 ' + alts(cap(made, 8)));

	return out;
}

module.exports = { ruleRelations, candidates, familyOfExisting };
