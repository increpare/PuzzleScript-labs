// A handful of small, independent edits between the single-object
		// presets and Mix. Use ordinary editable transform syntax throughout.
		if (presets.length > 1 && moving.length) {
			function extra(id, label, hint, text) {
				if (!text || text.length > 24000 || parseTransform(text, model).errors.length) return;
				add({ id: id, label: label, hint: hint, text: text, combined: true });
			}
			const choose = function (n, lines) { return lines.length ? 'choose ' + n + ' ' + alts(lines) + '\n' : ''; };
			const goals = allIds.filter(function (id) { return authored(id) && isGoal(id); });
			const frequent = function (ids, limit) { return ids.slice().sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, limit); };
			const actors = frequent(moving, 12);
			const other = frequent(movers.concat(goals), 12);
			const obstacles = frequent(blockers, 6);
			const walk = choose('1-4', actors.map(slide));
			// A static decoration or floor may cover every cell. Authored
			// overlap with this exact actor is positive evidence it can stand
			// there. Keep all same-layer exclusions and all other blockers.
			const overlap = new Map(actors.map(function (id) { return [id, new Set()]; }));
			model.levels.forEach(function (lv) {
				const b = lv.board;
				if (!b) return;
				for (let i = 0; i < b.w * b.h; i++) {
					for (const id of actors) if (hasBit(b.cells, i, id, model.stride)) {
						for (const f of blockers) if (layerOf(id) !== layerOf(f) && hasBit(b.cells, i, f, model.stride)) overlap.get(id).add(f);
					}
				}
			});
			const across = [];
			for (const id of actors) {
				const allowed = overlap.get(id);
				if (!allowed.size) continue;
				const open = cell(spotIds(id).filter(function (x) { return !allowed.has(x); }));
				across.push('[ ' + disp(id) + ' ] [ ' + open + ' ] -> [ ] [ ' + disp(id) + ' ]');
			}
			if (across.length) extra('surface', 'Move across terrain', 'Allow an actor to stand on terrain it occupies in authored levels.', choose('1-3', across));
			if (other.length && players.length) {
				extra('remix', 'Move two pieces', 'Relocate a movable piece or goal, then reposition a player.',
					choose('1-2', other.map(jump)) + choose(1, players.map(jump)));
			}
			if (obstacles.length) {
				// Add a constraint close to the action. The spot mask also
				// prevents covering a goal or another movable object.
				const near = [];
				obstacles.slice(0, 3).forEach(function (id) {
					players.concat(frequent(movers, 3)).slice(0, 5).forEach(function (actor) {
						near.push('[ ' + disp(actor) + ' | ' + spot(id) + ' ] -> [ ' + disp(actor) + ' | ' + disp(id) + ' ]');
					});
				});
				extra('detour', 'Add a detour', 'Shift a few pieces and put nearby obstacles in their way.',
					walk + choose('1-2', near));
				extra('landscape', 'Vary the layout', 'Change a few obstacles and relocate a player or movable piece.',
					choose('1-3', obstacles.map(place).concat(obstacles.map(function (id) { return '[ ' + disp(id) + ' ] -> [ ]'; }))) +
					choose(1, actors.map(jump)));
			}
			if (single && movers.length) {
				const pulls = movers.filter(function (m) { return layerOf(m) === layerOf(players[0]); }).map(function (m) {
					return '[ ' + spot(players[0]) + ' | ' + single + ' | ' + disp(m) + ' ] -> [ ' + single + ' | ' + disp(m) + ' | ]';
				});
				if (pulls.length) extra('retreat', 'Walk and pull', 'Start from this position and pull adjacent pieces while walking.',
					choose('3-12', pulls.concat([slide(players[0])])));
			}
			if (other.length) extra('tandem', 'Shuffle and relocate', 'Slide a few pieces, then relocate a movable piece or goal.',
				walk + choose('1-2', other.map(jump)));
		}
