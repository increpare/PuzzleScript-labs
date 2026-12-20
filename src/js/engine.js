'use strict';

/*
..................................
.............SOKOBAN..............
..................................
...........#.new game.#...........
..................................
.............continue.............
..................................
arrow keys to move................
x to action.......................
z to undo, r to restart...........
*/


let RandomGen = new RNG();
let pendingAgainTurn = null;
let againScratch = null;

function resetAgain() {
	againing = false;
	pendingAgainTurn = null;
	againScratch = null;
}

const intro_template = [
	"..................................",
	"..................................",
	"..................................",
	"......Puzzle Script Terminal......",
	"..............v 1.8...............",
	"..................................",
	"..................................",
	"..................................",
	".........insert cartridge.........",
	"..................................",
	"..................................",
	"..................................",
	".................................."
];

const messagecontainer_template = [
	"..................................",
	"..................................",
	"..................................",
	"..................................",
	"..................................",
	"..................................",
	"..................................",
	"..................................",
	"..................................",
	"..................................",
	"..........X to continue...........",
	"..................................",
	".................................."
];

const blank_row = "..................................";

const titletemplate_menu_startgame = [
	"............start game............",
	"..........#.start game.#..........",
	"-----------.start game.-----------"
]

const titletemplate_menu_newgame = [
	".............new game.............",
	"...........#.new game.#...........",
	"------------.new game.------------",

]

const titletemplate_menu_continue = [
	".............continue.............",
	"...........#.continue.#...........",
	"------------.continue.------------",
]

const titletemplate_controls = {
	arrows:
		".arrow keys to move...............",
	action:
		".X to action......................",
	undorestart:
		".Z to undo, R to restart..........",
	undo: 
		".Z to undo........................",
	restart: 
		".R to restart.....................",
};

const loading_line = "------------ loading  ------------";

let titleImage = [];
const TERMINAL_WIDTH = intro_template[0].length;
const TERMINAL_HEIGHT = intro_template.length;
let titleScreen = true;
let titleMode = 0;//1 means there are options
let titleSelection = 0;
let titleSelected = false;

function showContinueOptionOnTitleScreen() {
	return (curlevel > 0 || curlevelTarget !== null) && (curlevel in state.levels);
}

function hasLoadedGame() {
	return state !== introstate && state.levels.length > 0;
}

function gameCanvasCanReceiveInput() {
	return !IDE || (canvas !== null && hasLoadedGame());
}

function setGameCanvasFocusable(focusable) {
	if (!IDE || canvas === null) {
		return;
	}
	if (focusable) {
		canvas.setAttribute("tabindex", "-1");
	} else {
		canvas.blur();
		canvas.removeAttribute("tabindex");
		lastDownTarget = null;
		keybuffer = [];
	}
}

function unloadGame() {
	resetAgain();
	if (levelEditorOpened){
		printLevel();
	}
	levelEditorOpened = false;
	state = introstate;
	setGameCanvasFocusable(hasLoadedGame());
	level = new Level(0, 5, 5, 2, null);
	level.objects = new Int32Array(0);
	generateTitleScreen();
	canvasResize();
	redraw();
}


function align_centre(str, width) {
	if (str.length>=width){
		return str;
	}
	let free_space = width - str.length;
	let left_space = Math.floor(free_space / 2);
	let right_space = free_space - left_space;
	return '.'.repeat(left_space) + str + '.'.repeat(right_space);
}

function align_right(str,width) {
	if (str.length>=width){
		return str;
	}
	//first, if possible, add single space to right
	if (str.length<width-1){
		str = str + '.';
	}
	return str.padStart(width,'.');
}

function generateTitleScreen() {	
	titleMode = showContinueOptionOnTitleScreen() ? 1 : 0;
	
	if (state.levels.length === 0) {
		//if body has light-theme, set fgcolor to black, bgcolor to white
		if (document.body.classList.contains('light-theme')) {
			state.fgcolor = '#000000';
			state.bgcolor = '#FFFFFF';
		} else {
			state.fgcolor = '#FFFFFF';
			state.bgcolor = '#000000';
		}
		titleImage = intro_template;
		return;
	}

	let title = "PuzzleScript Game";
	if (state.metadata.title !== undefined) {
		title = state.metadata.title;
	}

	let title_lines = wordwrap(expandCJKCharacters(title), TERMINAL_WIDTH);
	title_lines = title_lines.map(l => align_centre(l,TERMINAL_WIDTH));
	let author_lines = [];
	if (state.metadata.author !== undefined) {
		author_lines = wordwrap(expandCJKCharacters("by " + state.metadata.author), TERMINAL_WIDTH);
		author_lines = author_lines.map(l => align_right(l,TERMINAL_WIDTH));
	}
	

	let layout_rows = {
		header: null,
		menu_options: [],
		controls: [titletemplate_controls.arrows],
	}	

	if (titleMode===0){
		if (titleSelected){
			layout_rows.menu_options.push(blank_row);
			layout_rows.menu_options.push(titletemplate_menu_startgame[2]);
			layout_rows.menu_options.push(blank_row);
		} else {
			layout_rows.menu_options.push(blank_row);
			layout_rows.menu_options.push(titletemplate_menu_startgame[1]);
			layout_rows.menu_options.push(blank_row);
		}
	} else {
		if (titleSelection===0){
			layout_rows.menu_options.push(titletemplate_menu_newgame[titleSelected?2:1]);
			layout_rows.menu_options.push(blank_row);
			layout_rows.menu_options.push(titletemplate_menu_continue[0]);
		} else {
			layout_rows.menu_options.push(titletemplate_menu_newgame[0]);
			layout_rows.menu_options.push(blank_row);
			layout_rows.menu_options.push(titletemplate_menu_continue[titleSelected?2:1]);
		}
	}

	const has_action = !('noaction' in state.metadata);
	const has_undo = !('noundo' in state.metadata);
	const has_restart = !('norestart' in state.metadata);

	let extra_header_rows = 0;
	if (has_action){
		layout_rows.controls.push(titletemplate_controls.action);
	} else {
		extra_header_rows++;
	}
	if (has_undo && has_restart){
		layout_rows.controls.push(titletemplate_controls.undorestart);
	}
	else if (has_restart){
		layout_rows.controls.push(titletemplate_controls.restart);
	} else if (has_undo){
		layout_rows.controls.push(titletemplate_controls.undo);
	} else {
		extra_header_rows++;
	}

	if (extra_header_rows>1){
		extra_header_rows--;
		layout_rows.controls.push(blank_row);
	}
	let header_size = 5 + extra_header_rows;
	//I have five rows to allocate to title + author
	let bs=0;
	let t_len = title_lines.length;
	let bm=0;
	let a_len = author_lines.length;
	let be=0;

	if (bs+t_len+bm+a_len+be<header_size){
		be++;
	}
	if (bs+t_len+bm+a_len+be<header_size){
		bm++;
	}
	if (bs+t_len+bm+a_len+be<header_size){
		bs++;
	}

	// if we've removed input options, we
	// allocate space above and below
	if (bs+t_len+bm+a_len+be<header_size){
		bs++;
	}
	
	//if they're too long, need to trim
	if (bs+t_len+bm+a_len+be>header_size){
		let title_trimmed=false;
		let author_trimmed=false;
		while (bs+t_len+bm+a_len+be>header_size){
			if (author_lines.length>1){
				author_lines.pop();
				author_trimmed=true;
				a_len--;
			} else if (title_lines.length>1){
				title_lines.pop();
				title_trimmed=true;
				t_len--;
			}
		}
		if (title_trimmed){
			logWarning("Game title is too long to fit on screen; truncating to fit.", state.metadata_lines.title, true);
		}
		if (author_trimmed){
			logWarning("Author name is too long to fit on screen; truncating to fit.", state.metadata_lines.author, true);
		}
	}

	let header = [];
	for (let i=0;i<bs;i++){
		header.push(blank_row);
	}
	for (let i=0;i<t_len;i++){
		header.push(title_lines[i]);
	}
	for (let i=0;i<bm;i++){
		header.push(blank_row);
	}
	for (let i=0;i<a_len;i++){
		header.push(author_lines[i]);
	}
	for (let i=0;i<be;i++){
		header.push(blank_row);
	}
	
	layout_rows.header = header;

	let selection_row = 0;
	/*now to build up the screen */
	titleImage = [];
		

	for (let i=0;i<layout_rows.header.length;i++){
		titleImage.push(layout_rows.header[i]);
	}

	for (let i=0;i<layout_rows.menu_options.length;i++){

		let cur_row = layout_rows.menu_options[i];
		if (cur_row.includes('---')){
			selection_row = titleImage.length;
		}

		titleImage.push(cur_row);

	}

	titleImage.push(blank_row);

	for (let i=0;i<layout_rows.controls.length;i++){
		titleImage.push(layout_rows.controls[i]);
	}

	titleImage.push(blank_row);

	while (titleImage.length<TERMINAL_HEIGHT){
		titleImage.push(blank_row);
	}
	
	titleImage.push(blank_row);

	let regen_letters = false;
	if (titleSelected){		
		let frame = get_title_animation_frame()+2;
		// frame = frame % 12; // loops not pingpong
		//want it to pingpong, not loop
		const loading_text = frame > 12;
		if (loading_text) {

			titleImage[selection_row] = loading_line;
			if (frame === 13){
				//in case it has new characters...
				regen_letters=true;
			}
		}
		frame = frame % 23;
		if (frame > 11) {
			frame = (11-(frame % 12));
		}
		const left_index_to_replace = 11-frame;
		const right_index_to_replace = 22+frame;
		if (!loading_text){
			//generate a string with "left_index_to_replace" spaces
			const spaces = ' '.repeat(left_index_to_replace);
			titleImage[selection_row] = spaces + '#' + titleImage[selection_row].slice(left_index_to_replace + 1, right_index_to_replace) + '#' + spaces;
			
		} else {
			titleImage[selection_row] = 
				titleImage[selection_row].slice(0, left_index_to_replace) 
				+ '#' 
				+ titleImage[selection_row].slice(left_index_to_replace + 1, right_index_to_replace) 
				+ '#' 
				+ titleImage[selection_row].slice(right_index_to_replace + 1);
		}

		if (frame === 2){
			//when animation starts playing (on frame 2), 
			regen_letters=true;
		}
	}


	

	for (let i=0;i<titleImage.length;i++){
		titleImage[i] = titleImage[i].replace(/\./g, ' ');
	}

	if (regen_letters){
		regenSpriteImages();
	}
}

const introstate = {
	title: "EMPTY GAME",
	attribution: "increpare",
	objectCount: 2,
	metadata: [],
	levels: [],
	bgcolor: "#000000",
	fgcolor: "#FFFFFF"
};

let state = introstate;

function deepClone(item) {
	if (!item) { return item; } // null, undefined values check

	let types = [Number, String, Boolean],
		result;

	// normalizing primitives if someone did new String('aaa'), or new Number('444');
	types.forEach(function (type) {
		if (item instanceof type) {
			result = type(item);
		}
	});

	if (typeof result === "undefined") {
		if (Object.prototype.toString.call(item) === "[object Array]") {
			result = [];
			item.forEach(function (child, index, array) {
				result[index] = deepClone(child);
			});
		} else if (typeof item === "object") {
			// testing that this is DOM
			if (item.nodeType && typeof item.cloneNode === "function") {
				result = item.cloneNode(true);
			} else if (!item.prototype) { // check that this is a literal
				if (item instanceof Date) {
					result = new Date(item);
				} else {
					// it is an object literal
					result = {};
					for (let i in item) {
						result[i] = deepClone(item[i]);
					}
				}
			} else {
				result = item;
			}
		} else {
			result = item;
		}
	}

	return result;
}

function wordwrap(str, width) {

	width = width || 75;
	let cut = true;

	if (!str) { return str; }

	let regex = '.{1,' + width + '}(\\s|$)' + (cut ? '|.{' + width + '}|.+$' : '|\\S+?(\\s|$)');

	return str.match(RegExp(regex, 'g'));

}

let splitMessage = [];

function expandCJKCharacters(message) {
	//CJK characters are 2 characters wide, so we need to insert a space after
	//each one to give them space
	let expandedMessage = "";
	for (let i = 0; i < message.length; i++) {
		let char = message[i];
		expandedMessage += char;
		if (!font.hasOwnProperty(char)) {
			expandedMessage +=  " ";
		}
	}
	return expandedMessage;
}
function drawMessageScreen() {
	titleMode = 0;
	textMode = true;
	titleImage = deepClone(messagecontainer_template);

	for (let i = 0; i < titleImage.length; i++) {
		titleImage[i] = titleImage[i].replace(/\./g, ' ');
	}

	let emptyLineStr = titleImage[9];
	let xToContinueStr = titleImage[10];

	titleImage[10] = emptyLineStr;

	let width = titleImage[0].length;

	let message;
	if (messagetext === "") {
		let leveldat = state.levels[curlevel];
		message = leveldat.message.trim();
	} else {
		message = messagetext;
	}

	splitMessage = wordwrap(expandCJKCharacters(message), titleImage[0].length);


	let offset = 5 - ((splitMessage.length / 2) | 0);
	if (offset < 0) {
		offset = 0;
	}

	let count = Math.min(splitMessage.length, 12);
	for (let i = 0; i < count; i++) {
		let m = splitMessage[i];
		let row = offset + i;
		let messageLength = m.length;
		let lmargin = ((width - messageLength) / 2) | 0;
		let rmargin = width - messageLength - lmargin;
		let rowtext = titleImage[row];
		titleImage[row] = rowtext.slice(0, lmargin) + m + rowtext.slice(lmargin + m.length);
	}

	let endPos = 10;
	if (count >= 10) {
		if (count < 12) {
			endPos = count + 1;
		} else {
			endPos = 12;
		}
	}
	if (quittingMessageScreen) {
		titleImage[endPos] = emptyLineStr;
	} else {
		titleImage[endPos] = xToContinueStr;
	}

	canvasResize();
}

let loadedLevelSeed = 0;

function loadLevelFromLevelDat(state, leveldat, randomseed, clearinputhistory, checkpoint) {
	if (!randomseed) {
		randomseed = (Math.random() + Date.now()).toString();
	}
	loadedLevelSeed = randomseed;
	RandomGen = new RNG(loadedLevelSeed);
	forceRegenImages = true;
	ignoreNotJustPressedAction = true;
	titleScreen = false;
	titleMode = showContinueOptionOnTitleScreen() ? 1 : 0;
	titleSelection = showContinueOptionOnTitleScreen() ? 1 : 0;
	titleSelected = false;
	resetAgain();
	if (leveldat === undefined) {
		consolePrint("Trying to access a level that doesn't exist.", true);
		goToTitleScreen();
		return;
	}
	if (leveldat.message === undefined) {
		titleMode = 0;
		textMode = false;
		tick_lazy_function_generation(false);
		level = leveldat.clone();
		RebuildLevelArrays();


		if (state !== undefined) {
			if (state.metadata.flickscreen !== undefined) {
				oldflickscreendat = [
					0,
					0,
					Math.min(state.metadata.flickscreen[0], level.width),
					Math.min(state.metadata.flickscreen[1], level.height)
				];
			} else if (state.metadata.zoomscreen !== undefined) {
				oldflickscreendat = [
					0,
					0,
					Math.min(state.metadata.zoomscreen[0], level.width),
					Math.min(state.metadata.zoomscreen[1], level.height)
				];
			}
		}

		backups = []
		if (checkpoint) {
			restartTarget = checkpoint;
			restartTargetIsCheckpoint = true;
			restoreLevel(checkpoint);
		} else {
			restartTarget = backupLevel();
			restartTargetIsCheckpoint = false;
		}
		keybuffer = [];

		if (!restartTargetIsCheckpoint && 'run_rules_on_level_start' in state.metadata) {
			runrulesonlevelstart_phase = true;
			processInput(-1, true);
			runrulesonlevelstart_phase = false;
		}
	} else {
		ignoreNotJustPressedAction = true;
		tryPlayShowMessageSound();
		drawMessageScreen();
		canvasResize();
	}

	if (clearinputhistory === true) {
		clearInputHistory();
	}
}

function loadLevelFromStateTarget(state, levelindex, target, randomseed) {
	let leveldat = target;
	curlevel = levelindex;
	curlevelTarget = target;
	if (leveldat.message === undefined) {
		if (levelindex === 0) {
			tryPlayStartLevelSound();
		} else {
			tryPlayStartLevelSound();
		}
	}
	loadLevelFromLevelDat(state, state.levels[levelindex], randomseed, undefined, target);
}

function loadLevelFromState(state, levelindex, randomseed) {
	let leveldat = state.levels[levelindex];
	curlevel = levelindex;
	curlevelTarget = null;
	if (leveldat !== undefined && leveldat.message === undefined) {
		if (levelindex === 0) {
			tryPlayStartLevelSound();
		} else {
			tryPlayStartLevelSound();
		}
	}
	loadLevelFromLevelDat(state, leveldat, randomseed);
}

let sprites = [
	{
		color: '#423563',
		dat: [
			[1, 1, 1, 1, 1],
			[1, 0, 0, 0, 1],
			[1, 0, 0, 0, 1],
			[1, 0, 0, 0, 1],
			[1, 1, 1, 1, 1]
		]
	},
	{
		color: '#252342',
		dat: [
			[0, 0, 1, 0, 0],
			[1, 1, 1, 1, 1],
			[0, 0, 1, 0, 0],
			[0, 1, 1, 1, 0],
			[0, 1, 0, 1, 0]
		]
	}
];


generateTitleScreen();
if (titleMode > 0) {
	titleSelection = 1;
}


function tryPlaySimpleSound(soundname) {
	if (state.sfx_Events[soundname] !== undefined) {
		let seed = state.sfx_Events[soundname];
		playSound(seed, true);
	}
}
function tryPlayTitleSound() {
	tryPlaySimpleSound("titlescreen");
}

function tryPlayStartGameSound() {
	tryPlaySimpleSound("startgame");
}

function tryPlayEndGameSound() {
	tryPlaySimpleSound("endgame");
}

function tryPlayCancelSound() {
	tryPlaySimpleSound("cancel");
}

function tryPlayStartLevelSound() {
	tryPlaySimpleSound("startlevel");
}

function tryPlayEndLevelSound() {
	tryPlaySimpleSound("endlevel");
}

function tryPlayUndoSound() {
	tryPlaySimpleSound("undo");
}

function tryPlayRestartSound() {
	tryPlaySimpleSound("restart");
}

function tryPlayShowMessageSound() {
	tryPlaySimpleSound("showmessage");
}

function tryPlayCloseMessageSound() {
	tryPlaySimpleSound("closemessage");
}

let backups = [];
let restartTarget;
// Checkpoints contain an already initialized board; fresh restart targets do not.
let restartTargetIsCheckpoint = false;
let turnObjectsModified = false;

function backupLevel() {
	if (level && level.solverExternalBackup && level.solverExternalBackup !== level.objects) {
		level.solverExternalBackup.set(level.objects);
		return {
			dat: level.solverExternalBackup,
			width: level.width,
			height: level.height,
			oldflickscreendat: oldflickscreendat.concat([]),
			borrowed: true
		};
	}
	let ret = {
		dat: new Int32Array(level.objects),
		width: level.width,
		height: level.height,
		oldflickscreendat: oldflickscreendat.concat([])
	};
	return ret;
}

function level4Serialization() {
	let ret = {
		dat: Array.from(level.objects),
		width: level.width,
		height: level.height,
		oldflickscreendat: oldflickscreendat.concat([])
	};
	return ret;
}



function setGameState(_state, command, randomseed) {

	if (_state === undefined) {
		_state = introstate;
		return;
	}
	oldflickscreendat = [];
	timer = 0;
	autotick = 0;
	winning = false;
	resetAgain();
	messageselected = false;
	STRIDE_MOV = _state.STRIDE_MOV;
	STRIDE_OBJ = _state.STRIDE_OBJ;
	LAYER_COUNT = _state.LAYER_COUNT;
	RebuildGameArrays();

	if (command === undefined) {
		command = ["restart"];
	}
	if ((state.levels.length === 0 || _state.levels.length === 0) && command.length > 0 && command[0] === "rebuild") {
		command = ["restart"];
	}
	if (randomseed === undefined) {
		randomseed = null;
	}
	RandomGen = new RNG(randomseed);

	state = _state;
	setGameCanvasFocusable(hasLoadedGame());

	if (command[0] !== "rebuild") {
		backups = [];
	}
	//set sprites
	sprites = [];
	let keys = Object.keys(state.objects);
	let keys_l = keys.length;
	for (let k_i = 0; k_i < keys_l; k_i++) {
		const k = keys[k_i];
		let object = state.objects[k];
		let sprite = {
			colors: object.colors,
			dat: object.spritematrix
		};
		sprites[object.id] = sprite;
	}
	if (state.metadata.realtime_interval !== undefined) {
		autotick = 0;
		autotickinterval = state.metadata.realtime_interval * 1000;
	} else {
		autotick = 0;
		autotickinterval = 0;
	}

	if (state.metadata.key_repeat_interval !== undefined) {
		repeatinterval = state.metadata.key_repeat_interval * 1000;
	} else {
		repeatinterval = 150;
	}

	if (state.metadata.again_interval !== undefined) {
		againinterval = state.metadata.again_interval * 1000;
	} else {
		againinterval = 150;
	}
	if (throttle_movement && autotickinterval === 0) {
		logWarning("throttle_movement is designed for use in conjunction with realtime_interval. Using it in other situations makes games gross and unresponsive, broadly speaking.  Please don't.");
	}
	norepeat_action = state.metadata.norepeat_action !== undefined;

	switch (command[0]) {
		case "restart":
			{
				winning = false;
				timer = 0;
				titleScreen = true;
				tryPlayTitleSound();
				textMode = true;
				titleSelection = showContinueOptionOnTitleScreen() ? 1 : 0;
				titleSelected = false;
				quittingMessageScreen = false;
				quittingTitleScreen = false;
				messageselected = false;
				titleMode = 0;
				if (showContinueOptionOnTitleScreen()) {
					titleMode = 1;
				}
				generateTitleScreen();
				break;
			}
		case "rebuild":
			{
				if (titleScreen) {
					generateTitleScreen();
				}
				break;
			}
		case "loadFirstNonMessageLevel": {
			for (let i = 0; i < state.levels.length; i++) {
				if (state.levels[i].hasOwnProperty("message")) {
					continue;
				}
				let targetLevel = i;
				curlevel = targetLevel;
				curlevelTarget = null;
				winning = false;
				timer = 0;
				titleScreen = false;
				textMode = false;
				tick_lazy_function_generation(false);
				titleSelection = showContinueOptionOnTitleScreen() ? 1 : 0;
				titleSelected = false;
				quittingMessageScreen = false;
				quittingTitleScreen = false;
				messageselected = false;
				titleMode = 0;
				loadLevelFromState(state, targetLevel, randomseed);
				break;
			}
			break;
		}
		case "loadLevel":
			{
				let targetLevel = command[1];
				curlevel = targetLevel;
				curlevelTarget = null;
				winning = false;
				timer = 0;
				titleScreen = false;
				textMode = false;
				tick_lazy_function_generation(false);
				titleSelection = showContinueOptionOnTitleScreen() ? 1 : 0;
				titleSelected = false;
				quittingMessageScreen = false;
				quittingTitleScreen = false;
				messageselected = false;
				titleMode = 0;
				loadLevelFromState(state, targetLevel, randomseed);
				break;
			}
		case "levelline":
			{
				let targetLine = command[1];
				for (let i = state.levels.length - 1; i >= 0; i--) {
					let level = state.levels[i];
					if (level.lineNumber <= targetLine + 1) {
						curlevel = i;
						curlevelTarget = null;
						winning = false;
						timer = 0;
						titleScreen = false;
						textMode = false;
						tick_lazy_function_generation(false);
						titleSelection = showContinueOptionOnTitleScreen() ? 1 : 0;
						titleSelected = false;
						quittingMessageScreen = false;
						quittingTitleScreen = false;
						messageselected = false;
						titleMode = 0;
						loadLevelFromState(state, i);
						break;
					}
				}
				break;
			}
	}

	if (command[0] !== "rebuild") {
		clearInputHistory();
	}
	canvasResize();


	if (state.sounds.length === 0) {
		killAudioButton();
	} else {
		showAudioButton();
	}

}

function RebuildGameArrays(){
	_o1 = new BitVec(STRIDE_OBJ);
	_o2 = new BitVec(STRIDE_OBJ);
	_o2_5 = new BitVec(STRIDE_OBJ);
	_o3 = new BitVec(STRIDE_OBJ);
	_o4 = new BitVec(STRIDE_OBJ);
	_o5 = new BitVec(STRIDE_OBJ);
	_o6 = new BitVec(STRIDE_OBJ);
	_o7 = new BitVec(STRIDE_OBJ);
	_o8 = new BitVec(STRIDE_OBJ);
	_o9 = new BitVec(STRIDE_OBJ);
	_o10 = new BitVec(STRIDE_OBJ);
	_o11 = new BitVec(STRIDE_OBJ);
	_o12 = new BitVec(STRIDE_OBJ);
	_changedObjects_a = new BitVec(STRIDE_OBJ);
	_changedObjects_b = new BitVec(STRIDE_OBJ);
	_changedMovements_a = new BitVec(STRIDE_MOV);
	_changedMovements_b = new BitVec(STRIDE_MOV);
	_allOnesObjects = new BitVec(STRIDE_OBJ);
	_allOnesMovements = new BitVec(STRIDE_MOV);
	for (let i = 0; i < _allOnesObjects.data.length; i++) _allOnesObjects.data[i] = -1;
	for (let i = 0; i < _allOnesMovements.data.length; i++) _allOnesMovements.data[i] = -1;
	_cumulativeChangedObjects = new BitVec(STRIDE_OBJ);
	_cumulativeChangedMovements = new BitVec(STRIDE_MOV);
	_lastGroupWriteObjects = new BitVec(STRIDE_OBJ);
	_lastGroupWriteMovements = new BitVec(STRIDE_MOV);
	_m1 = new BitVec(STRIDE_MOV);
	_m2 = new BitVec(STRIDE_MOV);
	_m3 = new BitVec(STRIDE_MOV);
	_movementVecs = [new BitVec(STRIDE_MOV), new BitVec(STRIDE_MOV), new BitVec(STRIDE_MOV)];
	_movementVecIndex = 0;
}

function RebuildLevelArrays() {
	level.movements = new Int32Array(level.n_tiles * STRIDE_MOV);

	level.rigidMovementAppliedMask = [];
	level.rigidGroupIndexMask = [];
	level.rowCellContents = [];
	level.rowCellContents_Movements = [];
	level.colCellContents = [];
	level.colCellContents_Movements = [];
	level.mapCellContents = new BitVec(STRIDE_OBJ);
	level.mapCellContents_Movements = new BitVec(STRIDE_MOV);

	for (let i = 0; i < level.height; i++) {
		level.rowCellContents[i] = new BitVec(STRIDE_OBJ);
	}
	for (let i = 0; i < level.width; i++) {
		level.colCellContents[i] = new BitVec(STRIDE_OBJ);
	}

	for (let i = 0; i < level.height; i++) {
		level.rowCellContents_Movements[i] = new BitVec(STRIDE_MOV);
	}
	for (let i = 0; i < level.width; i++) {
		level.colCellContents_Movements[i] = new BitVec(STRIDE_MOV);
	}

	if (state.rigid){
		for (let i = 0; i < level.n_tiles; i++) {
			level.rigidMovementAppliedMask[i] = new BitVec(STRIDE_MOV);
			level.rigidGroupIndexMask[i] = new BitVec(STRIDE_MOV);
		}
	}
}

let messagetext = "";

function applyDiff(diff, level_objects) {

	let index = 0;

	while (index < diff.dat.length) {
		let start_index = diff.dat[index];
		let copy_length = diff.dat[index + 1];
		if (copy_length === 0) {
			break;//tail of buffer is all 0s
		}
		for (let j = 0; j < copy_length; j++) {
			level_objects[start_index + j] = diff.dat[index + 2 + j];
		}
		index += 2 + copy_length;
	}
}

function unconsolidateDiff(before, after) {

	// If before is not a diff, return it, otherwise generate a complete 'before' 
	// state from the 'after' state and the 'diff' (remember, the diffs are all 
	// backwards...).
	if (!before.hasOwnProperty("diff")) {
		return before;
	}

	let after_objects = new Int32Array(after.dat);
	applyDiff(before, after_objects);

	return {
		dat: after_objects,
		width: before.width,
		height: before.height,
		oldflickscreendat: before.oldflickscreendat
	}
}

function restoreLevel(lev) {
	let diffing = lev.hasOwnProperty("diff");

	oldflickscreendat = lev.oldflickscreendat.concat([]);

	if (diffing) {
		applyDiff(lev, level.objects);
	} else {
		level.objects = new Int32Array(lev.dat);
	}

	if (level.width !== lev.width || level.height !== lev.height) {
		level.width = lev.width;
		level.height = lev.height;
		level.n_tiles = lev.width * lev.height;
		RebuildLevelArrays();
		//regenerate all other stride-related stuff
	}
	else {
		// layercount doesn't change

		for (let i = 0; i < level.n_tiles; i++) {
			level.movements[i] = 0;
		}

		if (state.rigid){
			for (let i = 0; i < level.n_tiles; i++) {
				level.rigidMovementAppliedMask[i].setZero();
				level.rigidGroupIndexMask[i].setZero();
			}
		}

		for (let i = 0; i < level.height; i++) {
			let rcc = level.rowCellContents[i];
			rcc.setZero();
		}
		for (let i = 0; i < level.width; i++) {
			let ccc = level.colCellContents[i];
			ccc.setZero();
		}
	}

	resetAgain();
	level.commandQueue = [];
	level.commandQueueSourceRules = [];
	if (level.solverZobristRecompute) {
		level.solverZobristRecompute();
	}
}

let zoomscreen = false;
let flickscreen = false;
let screenwidth = 0;
let screenheight = 0;


//compresses 'before' into diff
function consolidateDiff(before, after) {
	if (before.width !== after.width || before.height !== after.height || before.dat.length !== after.dat.length) {
		return before;
	}
	if (before.hasOwnProperty("diff") || after.hasOwnProperty("diff")) {
		return before;
	}
	//only generate diffs if level size is bigger than this
	if (before.dat.length < 1024) {
		return before;
	}
	//diff structure: repeating ( start,length, [ data ] )
	let result = new Int32Array(128);
	let position = 0;
	let chain = false;
	let chain_start_idx_in_diff = -1;
	let before_dat = before.dat;
	let after_dat = after.dat;
	for (let i = 0; i < before_dat.length; i++) {
		if (chain === false) {
			if (before_dat[i] !== after_dat[i]) {
				chain = true;
				chain_start_idx_in_diff = position;

				if (result.length < position + 4) {
					let doubled = new Int32Array(2 * result.length);
					doubled.set(result);
					result = doubled;
				}

				result[position + 0] = i;
				result[position + 1] = 1;
				result[position + 2] = before_dat[i];
				position += 3;
			}
		} else {
			if (before_dat[i] !== after_dat[i]) {

				if (position + 1 >= result.length) {
					if (result.length < position + 4) {
						let doubled = new Int32Array(2 * result.length);
						doubled.set(result);
						result = doubled;
					}
				}
				result[chain_start_idx_in_diff + 1]++;
				result[position] = before_dat[i];
				position++;
			} else {
				chain = false;
			}
		}
	}
	return {
		diff: true,
		dat: result,
		width: before.width,
		height: before.height,
		oldflickscreendat: before.oldflickscreendat
	}
}

function addUndoState(state) {
	backups.push(state);
	if (backups.length > 2 && !backups[backups.length - 1].hasOwnProperty("diff")) {
		backups[backups.length - 3] = consolidateDiff(backups[backups.length - 3], backups[backups.length - 2]);
	}
}

function DoRestart(force) {
	if (restarting === true) {
		return;
	}
	if (force !== true && ('norestart' in state.metadata)) {
		return;
	}

	if (againing) {
		DoUndo(force, true);
	}
	restarting = true;
	if (force !== true) {
		addUndoState(backupLevel());
	}

	if (verbose_logging) {
		consolePrint("--- restarting ---", true);
	}

	restoreLevel(restartTarget);
	tryPlayRestartSound();

	if (!restartTargetIsCheckpoint && 'run_rules_on_level_start' in state.metadata) {
		processInput(-1, true);
	}

	level.commandQueue = [];
	level.commandQueueSourceRules = [];
	restarting = false;
}

function backupDiffers() {
	if (backups.length === 0) {
		return true;
	}
	let bak = backups[backups.length - 1];

	if (bak.hasOwnProperty("diff")) {
		return bak.dat.length !== 0 && bak.dat[1] !== 0;//if it's empty or if it's all 0s
	} else {
		for (let i = 0; i < level.objects.length; i++) {
			if (level.objects[i] !== bak.dat[i]) {
				return true;
			}
		}
		return false;
	}
}

function DoUndo(force, ignoreDuplicates) {
	resetAgain();
	if ((!levelEditorOpened) && ('noundo' in state.metadata && force !== true)) {
		return;
	}
	if (verbose_logging) {
		consolePrint("--- undoing ---", true);
	}

	if (ignoreDuplicates) {
		while (backupDiffers() === false) {
			backups.pop();
		}
	}

	if (backups.length > 0) {
		let torestore = backups[backups.length - 1];
		restoreLevel(torestore);
		backups = backups.splice(0, backups.length - 1);
		if (!force) {
			tryPlayUndoSound();
		}
	}
}

function maskAggregateMatchesAtTile(mask, tileIndex) {
	const offset = tileIndex * STRIDE_OBJ;
	const data = mask.data;
	for (let word = 0; word < STRIDE_OBJ; word++) {
		const required = data[word] | 0;
		if ((level.objects[offset + word] & required) !== required) {
			return false;
		}
	}
	return true;
}

function maskAnyMatchesAtTile(mask, tileIndex) {
	const offset = tileIndex * STRIDE_OBJ;
	const data = mask.data;
	for (let word = 0; word < STRIDE_OBJ; word++) {
		if ((level.objects[offset + word] & data[word]) !== 0) {
			return true;
		}
	}
	return false;
}

function getPlayerPositions() {
	let result = [];
	let [aggregate,playerMask] = state.playerMask;
	if (aggregate){
		for (let i = 0; i < level.n_tiles; i++) {
			if (maskAggregateMatchesAtTile(playerMask, i)) {
				result.push(i);
			}
		}
	} else {
		for (let i = 0; i < level.n_tiles; i++) {
			if (maskAnyMatchesAtTile(playerMask, i)) {
				result.push(i);
			}
		}
	}
	return result;
}

function getLayersOfMask(cellMask) {
	let layers = [];
	for (let i = 0; i < state.objectCount; i++) {
		if (cellMask.get(i)) {
			let n = state.idDict[i];
			let o = state.objects[n];
			layers.push(o.layer)
		}
	}
	return layers;
}

function generatedFunctionSource(label, body) {
	return body + "\n//# sourceURL=puzzlescript/generated/" + label + ".js";
}

function LEVEL_MOVEMENT_WORD(index, array_size, word) {
	const base = array_size === 1 ? index : index + "*" + array_size;
	return "level.movements[" + base + (word === 0 ? "" : "+" + word) + "]";
}

function MOVEMENT_WORDS_EQUAL(prefix, vec, array_size) {
	let result = "(true";
	for (let i = 0; i < array_size; i++) {
		result += `&&(${prefix}${i} === ${vec}.data[${i}])`;
	}
	return result + ")";
}

let CACHE_MOVEENTITIESATINDEX = {}
function generate_moveEntitiesAtIndex(OBJECT_SIZE, MOVEMENT_SIZE) {
	
	const fn = `'use strict';
    let cellMask = level.getCell(positionIndex);
	${UNROLL("cellMask &= entityMask", OBJECT_SIZE)}
    let layers = getLayersOfMask(cellMask);

	let movementMask=_movementVecs[_movementVecIndex];
	_movementVecIndex=(_movementVecIndex+1)%_movementVecs.length;
	${LEVEL_GET_MOVEMENTS_INTO( "positionIndex", "movementMask", MOVEMENT_SIZE)}

    for (let i=0;i<layers.length;i++) {
    	${ISHIFTOR("movementMask", "dirMask", "(5 * layers[i])")}
    }
		
	const colIndex=(positionIndex/level.height)|0;
	const rowIndex=(positionIndex%level.height);
    ${LEVEL_SET_MOVEMENTS_REUSE_INDICES("positionIndex", "movementMask", MOVEMENT_SIZE)}
	`
	if (fn in CACHE_MOVEENTITIESATINDEX) {
		return CACHE_MOVEENTITIESATINDEX[fn];
	}
	return CACHE_MOVEENTITIESATINDEX[fn] = new Function("level", "positionIndex", "entityMask", "dirMask", generatedFunctionSource("moveEntitiesAtIndex", fn));
}


let CACHE_CALCULATEROWCOLMASKS = {}
function generate_calculateRowColMasks(OBJECT_SIZE, MOVEMENT_SIZE) {
	const fn = `'use strict';
		level.mapCellContents.data.fill(0);
		level.mapCellContents_Movements.data.fill(0);

		for (let i=0;i<level.width;i++) {
			let ccc = level.colCellContents[i];
			${SET_ZERO("ccc")}
			let ccc_Movements = level.colCellContents_Movements[i];
			${SET_ZERO("ccc_Movements")}
		}

		for (let i=0;i<level.height;i++) {
			let rcc = level.rowCellContents[i];
			${SET_ZERO("rcc")}
			let rcc_Movements = level.rowCellContents_Movements[i];
			${SET_ZERO("rcc_Movements")}
		}

		const objectsArr = level.objects;
		const movementsArr = level.movements;
		const mapCC = level.mapCellContents.data;
		const mapCCM = level.mapCellContents_Movements.data;
		for (let i=0;i<level.width;i++) {
			const colCC = level.colCellContents[i].data;
			const colCCM = level.colCellContents_Movements[i].data;
			let index = i*level.height;
			for (let j=0;j<level.height;j++) {
				${FOR(0, OBJECT_SIZE, w => `
				{
					const v = objectsArr[index${OBJECT_SIZE === 1 ? '' : '*' + OBJECT_SIZE}${w ? '+' + w : ''}];
					mapCC[${w}] |= v;
					level.rowCellContents[j].data[${w}] |= v;
					colCC[${w}] |= v;
				}`)}
				${FOR(0, MOVEMENT_SIZE, w => `
				{
					const v = movementsArr[index${MOVEMENT_SIZE === 1 ? '' : '*' + MOVEMENT_SIZE}${w ? '+' + w : ''}];
					mapCCM[${w}] |= v;
					level.rowCellContents_Movements[j].data[${w}] |= v;
					colCCM[${w}] |= v;
				}`)}
				index++;
			}
		}`
	if (fn in CACHE_CALCULATEROWCOLMASKS) {
		return CACHE_CALCULATEROWCOLMASKS[fn];
	}
	return CACHE_CALCULATEROWCOLMASKS[fn] = new Function("level", generatedFunctionSource("calculateRowColMasks", fn));
}

function startMovement(dir) {
	let movedany = false;
	let playerPositions = getPlayerPositions();
	for (let i = 0; i < playerPositions.length; i++) {
		let playerPosIndex = playerPositions[i];
		state.moveEntitiesAtIndex(level, playerPosIndex, state.playerMask[1], dir);
	}
	return playerPositions;
}

let dirMasksDelta = {
	1: [0, -1],//up
	2: [0, 1],//'down'  : 
	4: [-1, 0],//'left'  : 
	8: [1, 0],//'right' : 
	15: [0, 0],//'?' : 
	16: [0, 0],//'action' : 
	3: [0, 0]//'no'
};

let dirMaskName = {
	1: 'up',
	2: 'down',
	4: 'left',
	8: 'right',
	15: '?',
	16: 'action',
	3: 'no'
};

function repositionEntitiesOnLayer(positionIndex, layer, dirMask) {
	let delta = dirMasksDelta[dirMask];

	let dx = delta[0];
	let dy = delta[1];
	let tx = ((positionIndex / level.height) | 0);
	let ty = ((positionIndex % level.height));
	let maxx = level.width - 1;
	let maxy = level.height - 1;

	if ((tx === 0 && dx < 0) || (tx === maxx && dx > 0) || (ty === 0 && dy < 0) || (ty === maxy && dy > 0)) {
		return false;
	}

	let targetIndex = (positionIndex + delta[1] + delta[0] * level.height);

	let layerMask = state.layerMasks[layer];
	let targetMask = level.getCellInto(targetIndex, _o7);
	let sourceMask = level.getCellInto(positionIndex, _o8);

	if (layerMask.anyBitsInCommon(targetMask) && (dirMask !== 16)) {
		return false;
	}

	for (let i = 0; i < state.sfx_MovementMasks[layer].length; i++) {
		let o = state.sfx_MovementMasks[layer][i];
		let objectMask = o.objectMask;
		if (objectMask.anyBitsInCommon(sourceMask)) {
			let movementMask = level.getMovements(positionIndex);
			let directionMask = o.directionMask;
			if (movementMask.anyBitsInCommon(directionMask) && !level.sounds.canMove.includes(o.seed)) {
				level.sounds.canMove.push(o.seed);
			}
		}
	}

	let movingEntities = sourceMask.clone();
	sourceMask.iclear(layerMask);
	movingEntities.iand(layerMask);
	targetMask.ior(movingEntities);

	level.setCell(positionIndex, sourceMask);
	level.setCell(targetIndex, targetMask);

	let colIndex = (targetIndex / level.height) | 0;
	let rowIndex = (targetIndex % level.height);

	level.colCellContents[colIndex].ior(movingEntities);
	level.rowCellContents[rowIndex].ior(movingEntities);
	//corresponding movement stuff in setmovements
	return true;
}

let CACHE_REPOSITIONENTITIESATCELL = {}
function generate_repositionEntitiesAtCell(OBJECT_SIZE, MOVEMENT_SIZE) {
	let fn = `'use strict';
    const movementMask = level.getMovements(positionIndex);
    if (${IS_ZERO("movementMask",MOVEMENT_SIZE)}){
        return false;
	}

    let moved = false;
    ${FOR(0,LAYER_COUNT,layer=>`{
        const layerMovement = ${GETSHIFTOR("movementMask",0x1f, 5*layer)};
        if (layerMovement !== 0) {
            const thismoved = repositionEntitiesOnLayer(positionIndex, ${layer}, layerMovement);
            if (thismoved) {
                ${ISHIFTCLEAR("movementMask","layerMovement", 5*layer)}
                moved = true;
            }
        }
	}`)}

	${FOR(0,MOVEMENT_SIZE,i=>`
		level.movements[positionIndex * STRIDE_MOV + ${i}] = movementMask.data[${i}];
	`)}
		
	//corresponding object stuff in repositionEntitiesOnLayer
	const colIndex=(positionIndex/level.height)|0;
	const rowIndex=(positionIndex%level.height);
	${UNROLL("level.colCellContents_Movements[colIndex] |= movementMask",MOVEMENT_SIZE)}
	${UNROLL("level.rowCellContents_Movements[rowIndex] |= movementMask",MOVEMENT_SIZE)}
	${UNROLL("level.mapCellContents_Movements |= movementMask",MOVEMENT_SIZE)}
	
    return moved;`
	if (fn in CACHE_REPOSITIONENTITIESATCELL) {
		return CACHE_REPOSITIONENTITIESATCELL[fn];
	}
	return CACHE_REPOSITIONENTITIESATCELL[fn] = new Function("level", "positionIndex", generatedFunctionSource("repositionEntitiesAtCell", fn));
}

let ellipsisPattern = ['ellipsis'];


function Rule(rule) {
	this.direction = rule[0]; 		/* direction rule scans in */
	this.patterns = rule[1];		/* lists of CellPatterns to match */
	this.hasReplacements = rule[2];
	this.lineNumber = rule[3];		/* rule source for debugging */
	this.ellipsisCount = rule[4];		/* number of ellipses present */
	this.groupNumber = rule[5];		/* execution group number of rule */
	this.rigid = rule[6];
	this.commands = rule[7];		/* cancel, restart, sfx, etc */
	this.isRandom = rule[8];
	this.cellRowMasks = rule[9];
	this.cellRowMasks_Movements = rule[10];
	this.rulePlanMetadata = rule[11] || {
		schema_version: 1,
		has_ellipsis: this.ellipsisCount.some(count => count > 0),
		row_count: this.patterns.length,
		has_commands: this.commands.length > 0,
		command_names: this.commands.map(command => String(command[0])),
		simple_deterministic_row_rule: !this.isRandom &&
			!this.rigid &&
			!this.ellipsisCount.some(count => count > 0) &&
			this.patterns.length === 1 &&
			this.commands.length === 0,
	};
	const matchInteractionFastPathDisabled = typeof process !== 'undefined' &&
		process.env && process.env.PUZZLESCRIPT_DISABLE_MATCH_INTERACTION_OPT === '1';
	const groupRescanFastPathDisabled = typeof process !== 'undefined' &&
		process.env && process.env.PUZZLESCRIPT_DISABLE_GROUP_RESCAN_OPT === '1';
	this.skipOtherMatchRecheck = !matchInteractionFastPathDisabled &&
		this.rulePlanMetadata.may_invalidate_other_matches === false;
	const isolatedMatchCell = this.patterns.length === 1 && this.patterns[0].length === 1 &&
		this.ellipsisCount[0] === 0;
	this.skipSingleRuleGroupRescan = !matchInteractionFastPathDisabled && !groupRescanFastPathDisabled &&
		this.rulePlanMetadata.may_enable_other_matches === false &&
		this.rulePlanMetadata.fixed_replacements === true &&
		(isolatedMatchCell || this.rulePlanMetadata.may_invalidate_other_matches === false);
	// Phase 7B-2b: aggregate-direction bindings populated between match and
	// replace by captureAggregateBindings; consumed in CellReplacement.replace
	// via the inferredAggregateBindings entries.
	this.aggregateBindingsArr = rule[12] || null;
	this.aggregateCaptures = this.aggregateBindingsArr ? {} : null;
	// Phase 5c-1/5c-3: property-binding alias capture.
	// capturePropertyBindings scans the LHS source cell to find which alias
	// is present and satisfies the source movement predicate, then stashes
	// {objectId, layerIndex} on this.propertyCaptures keyed by property name.
	// CellReplacement.inferredPropertyBindings entries consume the captures.
	this.propertyBindingsArr = rule[13] || null;
	this.propertyCaptures = this.propertyBindingsArr ? {} : null;
	this.readMovements = rule[14];
	this.writeObjects = rule[15];
	this.writeMovements = rule[16];
	this.forceAlwaysRun = rule[17] === true;
	this.forceAlwaysRunReason = rule[18] || null;
	this.activeInputsMask = 0b111111;
	this.ruleMask = new BitVec(STRIDE_OBJ);
	this.applyAt = this.generateApplyAt(this.patterns, this.ellipsisCount, STRIDE_OBJ, STRIDE_MOV,
		this.skipOtherMatchRecheck);
	for (const m of this.cellRowMasks) {
		this.ruleMask.ior(m);
	}
	this.readObjects = rule[19] || this.ruleMask;

	/*I tried out doing a ruleMask_movements as well along the lines of the above,
	but it didn't help at all - I guess because almost every tick there are movements 
	somewhere on the board - move filtering works well at a row/col level, but is pretty 
	useless (or worse than useless) on a boardwide level*/

	
	this.cellRowMatches = [];
	
	if (lazyFunctionGeneration){
		WORKLIST_OBJECTS_TO_GENERATE_FUNCTIONS_FOR.push(this);
	} else {
		this.generate_all_MatchFunctions();
	}
	/* TODO: eliminate rigid, groupNumber, isRandom
	from this class by moving them up into a RuleGroup class */

	this.findMatches = this.generateFindMatchesFunction();
}

Rule.prototype.generate_all_MatchFunctions = function(){
	for (let i = 0; i < this.patterns.length; i++) {
		this.cellRowMatches.push(this.generateCellRowMatchesFunction(this.patterns[i], this.ellipsisCount[i]));
	}
}

// Phase 7B-2b: for each aggregate-direction binding, read the concrete
// movement bits from the matched LHS cell and stash them on
// this.aggregateCaptures keyed by aggregate name. The cell's
// CellReplacement.inferredAggregateBindings list reads from this scratch
// map at replace time.
Rule.prototype.captureAggregateBindings = function (level, tuple, delta) {
	const bindings = this.aggregateBindingsArr;
	if (!bindings || bindings.length === 0) return;
	const captures = this.aggregateCaptures;
	for (let bi = 0; bi < bindings.length; bi++) {
		const b = bindings[bi];
		const tupleEntry = tuple[b.sourceRow];
		const basePos = (typeof tupleEntry === 'number') ? tupleEntry : tupleEntry[0];
		const cellPos = basePos + b.sourceCell * delta;
		let sourceLayer = b.sourceLayer;
		if (b.sourcePropertyName) {
			const propertyCapture = this.propertyCaptures && this.propertyCaptures[b.sourcePropertyName];
			if (!propertyCapture) {
				captures[b.aggregateName] = 0;
				continue;
			}
			sourceLayer = propertyCapture.layerIndex;
		}
		const shift = 5 * sourceLayer;
		const wordIdx = shift >>> 5;
		const wordShift = shift & 31;
		const movementsBase = cellPos * STRIDE_MOV;
		let raw = level.movements[movementsBase + wordIdx] >>> wordShift;
		if (wordShift > 27) {
			raw |= level.movements[movementsBase + wordIdx + 1] << (32 - wordShift);
		}
		captures[b.aggregateName] = raw & b.aggregateMask;
	}
};

function getMovementBitsForLayerAt(level, cellPos, layerIndex) {
	const shift = 5 * layerIndex;
	const wordIdx = shift >>> 5;
	const wordShift = shift & 31;
	const movementsBase = cellPos * STRIDE_MOV;
	let raw = (level.movements[movementsBase + wordIdx] || 0) >>> wordShift;
	if (wordShift > 27) {
		raw |= (level.movements[movementsBase + wordIdx + 1] || 0) << (32 - wordShift);
	}
	return raw & 0x1f;
}

// Phase 5c-1/5c-3: scan the LHS source cell's objects to find which alias of
// each layer-coupled property is present and satisfies the source movement
// predicate, then stash {objectId, layerIndex} on this.propertyCaptures keyed
// by property name. CellReplacement.replace reads the captures to write the
// same alias at each sink position.
Rule.prototype.capturePropertyBindings = function (level, tuple, delta) {
	const bindings = this.propertyBindingsArr;
	if (!bindings || bindings.length === 0) return;
	const captures = this.propertyCaptures;
	for (let bi = 0; bi < bindings.length; bi++) {
		const b = bindings[bi];
		const tupleEntry = tuple[b.sourceRow];
		const basePos = (typeof tupleEntry === 'number') ? tupleEntry : tupleEntry[0];
		const cellPos = basePos + b.sourceCell * delta;
		const objectsBase = cellPos * STRIDE_OBJ;
		captures[b.propertyName] = null;
		for (let ai = 0; ai < b.aliases.length; ai++) {
			const alias = b.aliases[ai];
			const wordIdx = (alias.objectId / 32) | 0;
			const bitOffset = alias.objectId & 31;
			if ((level.objects[objectsBase + wordIdx] & (1 << bitOffset)) === 0) {
				continue;
			}
			const sourceMovementMode = b.sourceMovementMode || 0;
			if (sourceMovementMode !== 0) {
				const movementBits = getMovementBitsForLayerAt(level, cellPos, alias.layerIndex);
				const sourceMovementMask = b.sourceMovementMask || 0;
				if (sourceMovementMode === 1) {
					if (movementBits & sourceMovementMask) {
						continue;
					}
				} else if (sourceMovementMode === 3) {
					if ((movementBits & sourceMovementMask) === 0) {
						continue;
					}
				} else if ((movementBits & sourceMovementMask) !== sourceMovementMask) {
					continue;
				}
			}
			captures[b.propertyName] = alias;
			break;
		}
	}
};

let CACHE_RULE_CELLROWMATCHESFUNCTION = {}
Rule.prototype.generateCellRowMatchesFunction = function (cellRow, ellipsisCount) {
	if (ellipsisCount === 0) {
		let cr_l = cellRow.length;

		// Find which object and movement indices are actually used
		let usedObjectIndices = new Set();
		let usedMovementIndices = new Set();
		
		for (let i = 0; i < cr_l; i++) {
			const pattern = cellRow[i];
			for (let j = 0; j < STRIDE_OBJ; j++) {
				if (pattern.objectsPresent.data[j] || pattern.objectsMissing.data[j]) {
					usedObjectIndices.add(j);
				}
			}
			//and anyObjectsPresent
			for (let j = 0; j < pattern.anyObjectsPresent.length; j++) {
				for (let k = 0; k < STRIDE_OBJ; k++) {
					if (pattern.anyObjectsPresent[j].data[k]) {
						usedObjectIndices.add(k);
					}
				}
			}
			for (let j = 0; j < STRIDE_MOV; j++) {
				if (pattern.movementsPresent.data[j] || pattern.movementsMissing.data[j]) {
					usedMovementIndices.add(j);
				}
			}
			for (let j = 0; j < pattern.anyMovementsPresent.length; j++) {
				for (let k = 0; k < STRIDE_MOV; k++) {
					if (pattern.anyMovementsPresent[j].data[k]) {
						usedMovementIndices.add(k);
					}
				}
			}
			for (let j = 0; j < pattern.layerCoupledMovementMasks.length; j++) {
				const term = pattern.layerCoupledMovementMasks[j];
				for (let k = 0; k < term.layers.length; k++) {
					const layer = term.layers[k];
					for (let word = 0; word < STRIDE_OBJ; word++) {
						if (layer.objectMask.data[word]) {
							usedObjectIndices.add(word);
						}
					}
					for (let word = 0; word < STRIDE_MOV; word++) {
						if (layer.movementsAny.data[word] ||
							layer.movementsPresent.data[word] ||
							layer.movementsMissing.data[word]) {
							usedMovementIndices.add(word);
						}
					}
				}
			}
		}

		// Generate function with only used indices
		let fn = "";
		const objStride = STRIDE_OBJ === 1 ? '' : '*' + STRIDE_OBJ;
		const movStride = STRIDE_MOV === 1 ? '' : '*' + STRIDE_MOV;
		
		for (let i of usedObjectIndices) {
			fn += 'let cellObjects' + i + ' = objects[i' + objStride + (i ? '+' + i : '') + '];\n';
		}
		for (let i of usedMovementIndices) {
			fn += 'let cellMovements' + i + ' = movements[i' + movStride + (i ? '+' + i : '') + '];\n';
		}

		fn += 'const p0 = cellRow[0];\n';
		fn += "return " + cellRow[0].generateMatchString('p0');
		for (let cellIndex = 1; cellIndex < cr_l; cellIndex++) {
			fn += "&&cellRow[" + cellIndex + "].matches(i+" + cellIndex + "*d, objects, movements)";
		}
		fn += ";";

		if (fn in CACHE_RULE_CELLROWMATCHESFUNCTION) {
			return CACHE_RULE_CELLROWMATCHESFUNCTION[fn];
		}
		return CACHE_RULE_CELLROWMATCHESFUNCTION[fn] = new Function("cellRow", "i", 'd', 'objects', 'movements', generatedFunctionSource("cellRowMatches", fn));
	} else if (ellipsisCount === 1) {
		let cr_l = cellRow.length;

		let fn = `let result = EMPTY_MATCH_RESULT;
if(cellRow[0].matches(i, objects, movements)`;
		let cellIndex = 1;
		for (; cellRow[cellIndex] !== ellipsisPattern; cellIndex++) {
			fn += "&&cellRow[" + cellIndex + "].matches(i+" + cellIndex + "*d, objects, movements)";
		}
		cellIndex++;
		fn += `) {
	for (let k=kmin;k<kmax;k++) {
		if(cellRow[`+ cellIndex + `].matches((i+d*(k+` + (cellIndex - 1) + `)), objects, movements)`;
		cellIndex++;
		for (; cellIndex < cr_l; cellIndex++) {
			fn += "&&cellRow[" + cellIndex + "].matches((i+d*(k+" + (cellIndex - 1) + ")), objects, movements)";
		}
		fn += `){
			if (result===EMPTY_MATCH_RESULT) result=[];
			result.push([i,k]);
		}
	}
}
`;
		fn += "return result;"


		if (fn in CACHE_RULE_CELLROWMATCHESFUNCTION) {
			return CACHE_RULE_CELLROWMATCHESFUNCTION[fn];
		}
		return CACHE_RULE_CELLROWMATCHESFUNCTION[fn] = new Function("cellRow", "i", "kmax", "kmin", 'd', "objects", "movements", generatedFunctionSource("cellRowMatchesEllipsis1", fn));
	} else { //ellipsisCount===2
		let cr_l = cellRow.length;

		let ellipsis_index_1 = -1;
		let ellipsis_index_2 = -1;
		for (let cellIndex = 0; cellIndex < cr_l; cellIndex++) {
			if (cellRow[cellIndex] === ellipsisPattern) {
				if (ellipsis_index_1 === -1) {
					ellipsis_index_1 = cellIndex;
				} else {
					ellipsis_index_2 = cellIndex;
					break;
				}
			}
		}

		let fn = `let result = EMPTY_MATCH_RESULT;
if(cellRow[0].matches(i, objects, movements)`;

		for (let idx = 1; idx < ellipsis_index_1; idx++) {
			fn += "&&cellRow[" + idx + "].matches(i+" + idx + "*d, objects, movements)";
		}
		fn += ") {\n";

		//try match middle part
		fn += `
	for (let k1=k1min;k1<k1max;k1++) {
		if(cellRow[`+ (ellipsis_index_1 + 1) + `].matches((i+d*(k1+` + (ellipsis_index_1 + 1 - 1) + `)), objects, movements)`;
		for (let idx = ellipsis_index_1 + 2; idx < ellipsis_index_2; idx++) {
			fn += "&&cellRow[" + idx + "].matches((i+d*(k1+" + (idx - 1) + ")), objects, movements)";
		}
		fn += "		){\n";
		//try match right part

		fn += `
			for (let k2=k2min;k1+k2<kmax && k2<k2max;k2++) {
				if(cellRow[`+ (ellipsis_index_2 + 1) + `].matches((i+d*(k1+k2+` + (ellipsis_index_2 + 1 - 2) + `)), objects, movements)`;
		for (let idx = ellipsis_index_2 + 2; idx < cr_l; idx++) {
			fn += "&&cellRow[" + idx + "].matches((i+d*(k1+k2+" + (idx - 2) + ")), objects, movements)";
		}
		fn += `
				){
					if (result===EMPTY_MATCH_RESULT) result=[];
					result.push([i,k1,k2]);
				}
			}
		}
	}			
}	
return result;`;

		if (fn in CACHE_RULE_CELLROWMATCHESFUNCTION) {
			return CACHE_RULE_CELLROWMATCHESFUNCTION[fn];
		}
		return CACHE_RULE_CELLROWMATCHESFUNCTION[fn] = new Function("cellRow", "i", "kmax", "kmin", "k1max", "k1min", "k2max", "k2min", 'd', "objects", "movements", generatedFunctionSource("cellRowMatchesEllipsis2", fn));
	}
}


let STRIDE_OBJ = 1;
let STRIDE_MOV = 1;
let LAYER_COUNT = 1;
const FALSE_FUNCTION = new Function("return false;");
//shared result for the no-matches case in the match-scan functions. Callers
//treat an empty result as terminal and never mutate it (frozen so any future
//violation fails loudly rather than corrupting shared state).
const EMPTY_MATCH_RESULT = Object.freeze([]);

// We don't generate the matches functions all at once at initailization, we generate them in the background/as needed

function CellPattern(row) {
	this.objectsPresent = row[0];
	this.objectsMissing = row[1];
	this.anyObjectsPresent = row[2];
	this.movementsPresent = row[3];
	this.movementsMissing = row[4];
	this.layerCoupledMovementMasks = row[6];
	this.anyMovementsPresent = row[7] || [];
	if (lazyFunctionGeneration){
		WORKLIST_OBJECTS_TO_GENERATE_FUNCTIONS_FOR.push(this);
	} else {
		this.matches = this.generateMatchFunction();
	}
	this.replacement = row[5];

};


function CellReplacement(row) {
	this.objectsClear = row[0];
	this.objectsSet = row[1];
	this.movementsClear = row[2];
	this.movementsSet = row[3];
	this.movementsLayerMask = row[4];
	this.randomEntityMask = row[5];
	this.randomDirMask = row[6];
	this.layerCoupledMovementReplacements = row[7];
	this.inferredAggregateBindings = row[8] || [];
	this.inferredPropertyBindings = row[9] || [];
	this.inferredPropertySources = row[10] || [];
	this.replace = null;
};

CellPattern.prototype.replace = function (level, rule, currentIndex) {
	let fn = this.generateReplaceFunction(
			STRIDE_OBJ,
			STRIDE_MOV,
			rule
		);
	this.replace = fn;
	return this.replace(level, rule, currentIndex);
}

function bitVecWordExpression(prefix, bitvec, stride, formatWord, emptyResult, separator) {
	const parts = [];
	for (let i = 0; i < stride; i++) {
		const mask = bitvec.data[i];
		if (mask) {
			parts.push(formatWord(`${prefix}${i}`, mask));
		}
	}
	return parts.length === 0 ? emptyResult : parts.join(separator);
}

function layerCoupledMovementMaskMatchExpression(term) {
	const options = [];
	for (let i = 0; i < term.layers.length; i++) {
		const layer = term.layers[i];
		const objs = bitVecWordExpression('cellObjects', layer.objectMask, STRIDE_OBJ,
			(w, m) => `(${w}&${m})`, '0', '|');
		const any = bitVecWordExpression('cellMovements', layer.movementsAny, STRIDE_MOV,
			(w, m) => `(${w}&${m})`, '0', '|');
		const present = bitVecWordExpression('cellMovements', layer.movementsPresent, STRIDE_MOV,
			(w, m) => `((${w}&${m})===${m})`, 'true', '&&');
		const missing = bitVecWordExpression('cellMovements', layer.movementsMissing, STRIDE_MOV,
			(w, m) => `!(${w}&${m})`, 'true', '&&');
		const anyCheck = any === '0' ? 'true' : `(${any})`;
		options.push(`((${objs})&&(${anyCheck})&&(${present})&&(${missing}))`);
	}
	return options.length === 0 ? 'false' : options.join('||');
}

//patternExpr is a source-level expression that evaluates to this CellPattern in
//the generated function's scope (e.g. 'this' or 'cellRow[0]'). Masks are read
//from it at runtime rather than embedded as integer literals: the emitted source
//then depends only on the *shape* of the pattern (which words/terms are in
//play), so V8's source-keyed compilation cache can share one hot compiled
//function across patterns, games and recompiles. Empirically this is much
//faster than constant-specialized code.
CellPattern.prototype.generateMatchString = function (patternExpr) {
	let fn = "(true";
	for (let i = 0; i < Math.max(STRIDE_OBJ, STRIDE_MOV); ++i) {
		const co = 'cellObjects' + i;
		const cm = 'cellMovements' + i;
		const op = this.objectsPresent.data[i];
		const om = this.objectsMissing.data[i];
		const mp = this.movementsPresent.data[i];
		const mm = this.movementsMissing.data[i];
		const opExpr = patternExpr + '.objectsPresent.data[' + i + ']';
		const omExpr = patternExpr + '.objectsMissing.data[' + i + ']';
		const mpExpr = patternExpr + '.movementsPresent.data[' + i + ']';
		const mmExpr = patternExpr + '.movementsMissing.data[' + i + ']';
		if (op) {
			if (op & (op - 1))
				fn += '\t\t&& ((' + co + '&' + opExpr + ')===' + opExpr + ')\n';
			else
				fn += '\t\t&& (' + co + '&' + opExpr + ')\n';
		}
		if (om)
			fn += '\t\t&& !(' + co + '&' + omExpr + ')\n';
		if (mp) {
			if (mp & (mp - 1))
				fn += '\t\t&& ((' + cm + '&' + mpExpr + ')===' + mpExpr + ')\n';
			else
				fn += '\t\t&& (' + cm + '&' + mpExpr + ')\n';
		}
		if (mm)
			fn += '\t\t&& !(' + cm + '&' + mmExpr + ')\n';
	}
	for (let j = 0; j < this.anyObjectsPresent.length; j++) {
		fn += "\t\t&& (0";
		for (let i = 0; i < STRIDE_OBJ; ++i) {
			const aop = this.anyObjectsPresent[j].data[i];
			if (aop)
				fn += "|(cellObjects" + i + "&" + patternExpr + ".anyObjectsPresent[" + j + "].data[" + i + "])";
		}
		fn += ")";
	}
	for (let j = 0; j < this.anyMovementsPresent.length; j++) {
		fn += "\t\t&& (0";
		for (let i = 0; i < STRIDE_MOV; ++i) {
			const amp = this.anyMovementsPresent[j].data[i];
			if (amp)
				fn += "|(cellMovements" + i + "&" + patternExpr + ".anyMovementsPresent[" + j + "].data[" + i + "])";
		}
		fn += ")";
	}
	for (let j = 0; j < this.layerCoupledMovementMasks.length; j++) {
		fn += "\t\t&& (" + layerCoupledMovementMaskMatchExpression(this.layerCoupledMovementMasks[j]) + ")\n";
	}
	fn += '\t)';
	return fn;
}

let CACHE_CELLPATTERN_MATCHFUNCTION = new Map();
CellPattern.prototype.generateMatchFunction = function() {
    // The generated source reads the masks through 'this' at runtime, so it
    // depends only on the pattern's shape - the source itself is the cache key.
    // Patterns with the same shape share one function object (and so share
    // V8's type feedback, keeping the shared function optimized).
    const objStride = STRIDE_OBJ === 1 ? '' : `*${STRIDE_OBJ}`;
    const movStride = STRIDE_MOV === 1 ? '' : `*${STRIDE_MOV}`;

    let fn = '';
    const expression = this.generateMatchString('this');
    // Derive loads from the expression so advanced predicates (including
    // layer-coupled properties and any-movement masks) cannot lose a word.
    const referenced = new Set(expression.match(/\bcell(?:Objects|Movements)\d+\b/g));
    for (let i = 0; i < STRIDE_OBJ; ++i) {
        if (referenced.has(`cellObjects${i}`)) {
            fn += `const cellObjects${i} = objects[i${objStride}${i ? '+' + i : ''}];\n`;
        }
    }
    for (let i = 0; i < STRIDE_MOV; ++i) {
        if (referenced.has(`cellMovements${i}`)) {
            fn += `const cellMovements${i} = movements[i${movStride}${i ? '+' + i : ''}];\n`;
        }
    }
    fn += `return ${expression};`;

    let result = CACHE_CELLPATTERN_MATCHFUNCTION.get(fn);
    if (result === undefined) {
        result = new Function("i", "objects", "movements", generatedFunctionSource("cellPatternMatch", fn));
        CACHE_CELLPATTERN_MATCHFUNCTION.set(fn, result);
    }
    return result;
}

let _o1, _o2, _o2_5, _o3, _o4, _o5, _o6, _o7, _o8, _o9, _o10, _o11, _o12;
let _m1, _m2, _m3;

function generateSparseReplaceFunction(replacement, objectSize, movementSize) {
	const objectWords = [];
	const movementWords = [];
	for (let i = 0; i < objectSize; i++) {
		if (replacement.objectsClear.data[i] || replacement.objectsSet.data[i]) objectWords.push(i);
	}
	for (let i = 0; i < movementSize; i++) {
		if (replacement.movementsClear.data[i] || replacement.movementsLayerMask.data[i] || replacement.movementsSet.data[i]) movementWords.push(i);
	}
	if (objectWords.length === 0 && movementWords.length === 0) return FALSE_FUNCTION;

	// Mask values vary between patterns; the generated code only depends on word positions and strides.
	// Share generated functions between patterns with the same sparse shape.
	const key = `sparse:${objectSize},${movementSize}:${objectWords}:${movementWords}`;
	if (key in CACHE_CELLPATTERN_REPLACEFUNCTION) return CACHE_CELLPATTERN_REPLACEFUNCTION[key];

	let reads = '';
	let writes = '';
	const changes = [];

	for (const i of objectWords) {
		reads += `
			const oldObject${i} = level.objects[currentIndex * ${objectSize} + ${i}];
			const newObject${i} = (oldObject${i} & ~replacement.objectsClear.data[${i}]) | replacement.objectsSet.data[${i}];
		`;
		changes.push(`oldObject${i} !== newObject${i}`);
		writes += `
			level.objects[currentIndex * ${objectSize} + ${i}] = newObject${i};
			level.sounds.created.data[${i}] |= newObject${i} & ~oldObject${i};
			level.sounds.destroyed.data[${i}] |= oldObject${i} & ~newObject${i};
			level.rowCellContents[row].data[${i}] |= newObject${i};
			level.colCellContents[col].data[${i}] |= newObject${i};
			level.mapCellContents.data[${i}] |= newObject${i};
		`;
	}

	for (const i of movementWords) {
		reads += `
			const oldMovement${i} = level.movements[currentIndex * ${movementSize} + ${i}];
			const newMovement${i} = (oldMovement${i} & ~(replacement.movementsClear.data[${i}] | replacement.movementsLayerMask.data[${i}])) | replacement.movementsSet.data[${i}];
		`;
		changes.push(`oldMovement${i} !== newMovement${i}`);
		writes += `
			level.movements[currentIndex * ${movementSize} + ${i}] = newMovement${i};
			level.rowCellContents_Movements[row].data[${i}] |= newMovement${i};
			level.colCellContents_Movements[col].data[${i}] |= newMovement${i};
			level.mapCellContents_Movements.data[${i}] |= newMovement${i};
		`;
	}

	let trackObjects = '';
	if (objectWords.length) {
		trackObjects = `
		if (${objectWords.map(i => `oldObject${i} !== newObject${i}`).join(' || ')}) {
			turnObjectsModified = true;
			// Hashing and target-version tracking consume a complete cell before
			// the caller writes it. Preserve untouched words in that view.
			if (level.solverZobristUpdateCell) {
				const next = _o2_5;
				for (let word = 0; word < ${objectSize}; word++) {
					next.data[word] = level.objects[currentIndex * ${objectSize} + word];
				}
				${objectWords.map(i => `next.data[${i}] = newObject${i};`).join('\n')}
				level.solverZobristUpdateCell(currentIndex, next);
			}
		}`;
	}
	// Summary masks accumulate bits during a turn; untouched words are already covered.
	return CACHE_CELLPATTERN_REPLACEFUNCTION[key] = new Function('level', 'rule', 'currentIndex', generatedFunctionSource('cellPatternSparseReplace', `
		'use strict';
		const replacement = this.replacement;
		${reads}
		if (!(${changes.join(' || ')})) return false;
		const row = currentIndex % level.height;
		const col = (currentIndex / level.height) | 0;
		${trackObjects}
		${writes}
		return true;
	`));
}

let CACHE_CELLPATTERN_REPLACEFUNCTION = {}
let _replace_function_key_array = new Int32Array(0);


CellPattern.prototype.generateReplaceFunction = function (OBJECT_SIZE, MOVEMENT_SIZE,rule) {
	if (this.replacement===null){
		return FALSE_FUNCTION;
	}

	const rigidGroupIndex = rule.rigid ? (state.groupNumber_to_RigidGroupIndex[rule.groupNumber] + 1) : 0;
	const hasCoupledReplacements = this.replacement.layerCoupledMovementReplacements.length > 0;
	const hasInferredAggregateBindings = this.replacement.inferredAggregateBindings.length > 0;
	const hasInferredPropertyBindings = this.replacement.inferredPropertyBindings.length > 0;
	const hasInferredPropertySources = this.replacement.inferredPropertySources.length > 0;

	const replace_randomEntityMask_zero = this.replacement.randomEntityMask.iszero()
	const replace_randomDirMask_zero = this.replacement.randomDirMask.iszero()
	let deterministic = replace_randomEntityMask_zero && replace_randomDirMask_zero;

	if (!replace_randomEntityMask_zero) {
		// Keep the original ascending ID order. The generated function may be
		// shared across games with identical masks but different layer mappings.
		const choices = [];
		for (let id = 0; id < 32 * OBJECT_SIZE; id++) {
			if (this.replacement.randomEntityMask.get(id)) {
				choices.push({id, layer: state.objects[state.idDict[id]].layer});
			}
		}
		this.replacement.randomEntityChoices = choices;
	}

	let key;
	if (deterministic && !rule.rigid && !hasCoupledReplacements &&
		!hasInferredAggregateBindings && !hasInferredPropertyBindings && !hasInferredPropertySources) {
		return generateSparseReplaceFunction(this.replacement, OBJECT_SIZE, MOVEMENT_SIZE);
	} else {
		// The random-entity and rigid blocks still embed pattern/rule-specific
		// constants in the source, so key on the full mask values.
		const array_len = 3*OBJECT_SIZE + 4*MOVEMENT_SIZE + 3;
		if (array_len!==_replace_function_key_array.length) {
			_replace_function_key_array = new Int32Array(array_len);
		}

		const key_array = _replace_function_key_array;
		for (let i = 0; i < OBJECT_SIZE; i++) {
			key_array[i] = this.replacement.objectsSet.data[i] || 0;
			key_array[i+OBJECT_SIZE] = this.replacement.objectsClear.data[i] || 0;
			key_array[i+2*OBJECT_SIZE+3*MOVEMENT_SIZE] = this.replacement.randomEntityMask.data[i] || 0;
		}
		for (let i = 0; i < MOVEMENT_SIZE; i++) {
			key_array[i+2*OBJECT_SIZE] = this.replacement.movementsSet.data[i] || 0;
			key_array[i+2*OBJECT_SIZE+MOVEMENT_SIZE] = this.replacement.movementsClear.data[i] || 0;
			key_array[i+2*OBJECT_SIZE+2*MOVEMENT_SIZE] = this.replacement.movementsLayerMask.data[i] || 0;
			key_array[i+3*OBJECT_SIZE+3*MOVEMENT_SIZE] = this.replacement.randomDirMask.data[i] || 0;
		}
		key_array[3*OBJECT_SIZE + 4*MOVEMENT_SIZE] = OBJECT_SIZE;
		key_array[3*OBJECT_SIZE + 4*MOVEMENT_SIZE+1] = MOVEMENT_SIZE;
		key_array[3*OBJECT_SIZE + 4*MOVEMENT_SIZE+2] = rule.rigid;

		// The rigid block embeds the rule's rigid-group index and the rigid and
		// random-dir blocks loop over the layer count, so those must be part of
		// the key: rigid rules with identical masks but different groups (or
		// different games that happen to share mask values) must not share a
		// generated function.
		key = key_array.toString()
			+ (hasCoupledReplacements ? ",c" : "")
			+ (hasInferredAggregateBindings ? ",a" : "")
			+ (hasInferredPropertyBindings ? ",p" : "")
			+ (hasInferredPropertySources ? ",s" : "")
			+ ",lc" + level.layerCount
			+ (rule.rigid ? ",rg" + rigidGroupIndex : "");
	}
	if (key in CACHE_CELLPATTERN_REPLACEFUNCTION) {
		return CACHE_CELLPATTERN_REPLACEFUNCTION[key];
	}

	let fn = `
		let replace = this.replacement;
		${IF_LAZY(!replace_randomDirMask_zero, () => `
		const replace_RandomDirMask = replace.randomDirMask;
		`)}
		// Using IMPORT_COMPILE_TIME_ARRAY should make the following three declarations faster,
		// but it really slows down the compiler.
		const objectsSet = _o1;
		${UNROLL("objectsSet = replace.objectsSet", OBJECT_SIZE)}

		const objectsClear = _o2;
		${UNROLL("objectsClear = replace.objectsClear", OBJECT_SIZE)}

		${IF_LAZY(hasInferredPropertyBindings, () => `
		// Phase 5c-1: OR the captured alias's object bit into objectsSet at
		// each inferred property sink. Also clear the captured alias's layer
		// so the new bit lands cleanly (mirrors the splitter's per-alias
		// objectsClear |= layerMask).
		const inferredPropertyBindings = replace.inferredPropertyBindings;
		const propertyCaptures = rule.propertyCaptures;
		for (let bi = 0; bi < inferredPropertyBindings.length; bi++) {
			const b = inferredPropertyBindings[bi];
			const captured = propertyCaptures[b.propertyName];
			if (captured) {
				objectsClear.ior(state.layerMasks[captured.layerIndex]);
				objectsSet.ibitset(captured.objectId);
			}
		}
		`)}

		${IF_LAZY(hasInferredPropertySources, () => `
		// Phase 5c-2: dynamically clear the captured alias's layer at the
		// source cell. The splitter clears only the matched alias's layer per
		// iteration; clearing all property-alias layers statically would
		// remove unrelated aliases that happen to coexist at the source.
		const inferredPropertySources = replace.inferredPropertySources;
		const propertyCapturesS = rule.propertyCaptures;
		for (let si = 0; si < inferredPropertySources.length; si++) {
			const s = inferredPropertySources[si];
			const captured = propertyCapturesS[s.propertyName];
			if (captured) {
				objectsClear.ior(state.layerMasks[captured.layerIndex]);
			}
		}
		`)}

		const movementsSet = _m1;
		${UNROLL("movementsSet = replace.movementsSet", MOVEMENT_SIZE)}

		${IF_LAZY(hasInferredAggregateBindings, () => `
		// Phase 7B-2b: OR captured aggregate-direction bits into movementsSet
		// at each inferred sink's layer position.
		const inferredAggregateBindings = replace.inferredAggregateBindings;
		const aggregateCaptures = rule.aggregateCaptures;
		const propertyCapturesForAggregates = rule.propertyCaptures;
		for (let bi = 0; bi < inferredAggregateBindings.length; bi++) {
			const b = inferredAggregateBindings[bi];
			const captured = aggregateCaptures[b.aggregateName];
			if (captured) {
				let layerIndex = b.layerIndex;
				if (b.propertyName) {
					const propertyCaptured = propertyCapturesForAggregates && propertyCapturesForAggregates[b.propertyName];
					if (!propertyCaptured) continue;
					layerIndex = propertyCaptured.layerIndex;
				}
				movementsSet.ishiftor(captured, 5 * layerIndex);
			}
		}
		`)}

		const movementsClear = _m2;

		${FOR(0,MOVEMENT_SIZE,i=>
			`movementsClear.data[${i}] = replace.movementsClear.data[${i}] | replace.movementsLayerMask.data[${i}];\n`
		)}

		${IF_LAZY(hasInferredAggregateBindings, () => `
		// Phase 5c-4: property-attached aggregate sinks need dynamic layer
		// clearing because the destination layer is the captured alias layer.
		for (let bi = 0; bi < inferredAggregateBindings.length; bi++) {
			const b = inferredAggregateBindings[bi];
			if (!b.propertyName) continue;
			const propertyCaptured = propertyCapturesForAggregates && propertyCapturesForAggregates[b.propertyName];
			if (!propertyCaptured) continue;
			movementsClear.ishiftor(0x1f, 5 * propertyCaptured.layerIndex);
		}
		`)}

		${IF_LAZY(hasInferredPropertySources, () => `
		// Phase 5c-2: also clear the captured alias's layer's movement bits
		// at the source cell (the splitter's postMovementsLayerMask_r covered
		// this when the layer was in LHS but not RHS).
		const inferredPropertySourcesM = replace.inferredPropertySources;
		const propertyCapturesSM = rule.propertyCaptures;
		for (let si = 0; si < inferredPropertySourcesM.length; si++) {
			const s = inferredPropertySourcesM[si];
			const captured = propertyCapturesSM[s.propertyName];
			if (captured) {
				movementsClear.ishiftor(0x1f, 5 * captured.layerIndex);
			}
		}
		`)}

		${IF_LAZY(hasInferredPropertyBindings, () => `
		// Phase 5c-3: when a sink specifies a direction, also clear the
		// captured layer's prior movement bits and set the sink's direction.
		const inferredPropertyBindingsM = replace.inferredPropertyBindings;
		const propertyCapturesM = rule.propertyCaptures;
		for (let bi = 0; bi < inferredPropertyBindingsM.length; bi++) {
			const b = inferredPropertyBindingsM[bi];
			if (b.dirMode === 0) continue;
			const captured = propertyCapturesM[b.propertyName];
			if (!captured) continue;
			movementsClear.ishiftor(0x1f, 5 * captured.layerIndex);
			if (b.dirMode === 2) {
				movementsSet.ishiftor(b.dirMask, 5 * captured.layerIndex);
			}
		}
		`)}

		${IF_LAZY(!replace_randomEntityMask_zero,()=>`
			const choices = replace.randomEntityChoices;
			const o = choices[Math.floor(level.randomGen.uniform() * choices.length)];
			${IBITSET("objectsSet", "o.id")}
			${UNROLL("objectsClear |= state.layerMasks[o.layer]", OBJECT_SIZE)}
			${ISHIFTOR("movementsClear", "0x1f", "(5 * o.layer)")}
		`)}
		${IF_LAZY(!replace_randomDirMask_zero,()=>`
			${FOR(0, LAYER_COUNT, layerIndex =>
			`{
				if (${GET("replace_RandomDirMask", 5*layerIndex )}) {
					const randomDir = Math.floor(level.randomGen.uniform()*4);
					${IBITSET("movementsSet", `(randomDir + 5 * ${layerIndex})`)}
				}
			}`
			)}
		`)}
		


		const oldCellMask = _o3;
		${LEVEL_GET_CELL_INTO("level", "currentIndex", "oldCellMask", OBJECT_SIZE)}

		const curCellMask = _o2_5;
		${FOR(0, OBJECT_SIZE,i=>`
			curCellMask.data[${i}] = (oldCellMask.data[${i}] & (~objectsClear.data[${i}])) | objectsSet.data[${i}];
		`)}

		const curMovementMask = _m3;
		${FOR(0, MOVEMENT_SIZE, i => `
			const oldMovement${i} = ${LEVEL_MOVEMENT_WORD("currentIndex", MOVEMENT_SIZE, i)};
		`)}
		${IF_LAZY(hasCoupledReplacements, () => `
		const layerCoupledMovementReplacements = replace.layerCoupledMovementReplacements;
		for (let coupledIndex = 0; coupledIndex < layerCoupledMovementReplacements.length; coupledIndex++) {
			const coupled = layerCoupledMovementReplacements[coupledIndex];
			for (let layerTermIndex = 0; layerTermIndex < coupled.layers.length; layerTermIndex++) {
				const layerTerm = coupled.layers[layerTermIndex];
				let objectMatches = false;
				for (let wordIndex = 0; wordIndex < ${OBJECT_SIZE}; wordIndex++) {
					if (oldCellMask.data[wordIndex] & layerTerm.objectMask.data[wordIndex]) {
						objectMatches = true;
						break;
					}
				}
				if (!objectMatches) {
					continue;
				}
				let movementMatches = true;
				for (let wordIndex = 0; wordIndex < ${MOVEMENT_SIZE}; wordIndex++) {
					const oldMovementWord = level.movements[currentIndex * ${MOVEMENT_SIZE} + wordIndex];
					const anyMask = layerTerm.movementsAny.data[wordIndex];
					if (anyMask && !(oldMovementWord & anyMask)) {
						movementMatches = false;
						break;
					}
					const presentMask = layerTerm.movementsPresent.data[wordIndex];
					if (presentMask && ((oldMovementWord & presentMask) !== presentMask)) {
						movementMatches = false;
						break;
					}
					const missingMask = layerTerm.movementsMissing.data[wordIndex];
					if (missingMask && (oldMovementWord & missingMask)) {
						movementMatches = false;
						break;
					}
				}
				if (!movementMatches) {
					continue;
				}
				movementsClear.ishiftor(0x1f, 5 * layerTerm.layerIndex);
				if (coupled.replacementAggregateName) {
					const aggregateCaptured = rule.aggregateCaptures &&
						rule.aggregateCaptures[coupled.replacementAggregateName];
					if (aggregateCaptured) {
						movementsSet.ishiftor(aggregateCaptured, 5 * layerTerm.layerIndex);
					}
				} else if (coupled.replacementMovementMask) {
					movementsSet.ishiftor(coupled.replacementMovementMask, 5 * layerTerm.layerIndex);
				}
			}
		}
		`)}
		${FOR(0, MOVEMENT_SIZE, i => `
			curMovementMask.data[${i}] = (oldMovement${i} & (~movementsClear.data[${i}])) | movementsSet.data[${i}]
		`)}


		let curRigidGroupIndexMask;
		let curRigidMovementAppliedMask;
		let rigidchange=false;		
		${IF_LAZY(rule.rigid,()=>`
			const rigidGroupIndex = ${rigidGroupIndex};
			const rigidMask = new BitVec(${STRIDE_MOV});
			${FOR(0,level.layerCount,layer=>`
				${ISHIFTOR("rigidMask", "rigidGroupIndex", layer * 5)}
			`)}
			${UNROLL("rigidMask &= replace.movementsLayerMask", MOVEMENT_SIZE)}
			
			curRigidGroupIndexMask = level.rigidGroupIndexMask[currentIndex] || new BitVec(${STRIDE_MOV});
			curRigidMovementAppliedMask = level.rigidMovementAppliedMask[currentIndex] || new BitVec(${STRIDE_MOV});


			// Don't allow subsequent rigid rules to alter already-assigned ownership;
			// (and: group indices are numeric codes, not flags.)
			// cf https://github.com/increpare/PuzzleScript/issues/1206
			${UNROLL("rigidMask &= ~curRigidMovementAppliedMask", MOVEMENT_SIZE)}
			if (${IS_NONZERO("rigidMask", MOVEMENT_SIZE)})
			{
				${UNROLL("curRigidGroupIndexMask |= rigidMask", MOVEMENT_SIZE)}
				${UNROLL("curRigidMovementAppliedMask |= replace.movementsLayerMask", MOVEMENT_SIZE)}
				rigidchange=true;
			}
		`)}
		
		if (${EQUALS("oldCellMask", "curCellMask", OBJECT_SIZE)} 
			&& ${MOVEMENT_WORDS_EQUAL("oldMovement", "curMovementMask", MOVEMENT_SIZE)} 
			&& !rigidchange) { 
			//nothing changed
			return false;
		}
				
		if (rigidchange) {
			level.rigidGroupIndexMask[currentIndex] = curRigidGroupIndexMask;
			level.rigidMovementAppliedMask[currentIndex] = curRigidMovementAppliedMask;
		}

		const created = _o4;
		${UNROLL("created = curCellMask", OBJECT_SIZE)}
		${UNROLL("created &= ~oldCellMask", OBJECT_SIZE)}
		${UNROLL("level.sounds.created |= created", OBJECT_SIZE)}
		
		const destroyed = _o5;
		${UNROLL("destroyed = oldCellMask", OBJECT_SIZE)}
		${UNROLL("destroyed &= ~curCellMask", OBJECT_SIZE)}
		${UNROLL("level.sounds.destroyed |= destroyed", OBJECT_SIZE)}

		${LEVEL_UPDATE_CELL_HASH("level", "currentIndex", "curCellMask")}
		${LEVEL_SET_CELL("level", "currentIndex", "curCellMask", OBJECT_SIZE)}

		const colIndex=(currentIndex/level.height)|0;
		const rowIndex=(currentIndex%level.height);

		${LEVEL_SET_MOVEMENTS_REUSE_INDICES("currentIndex", "curMovementMask", MOVEMENT_SIZE)}

		${UNROLL("level.colCellContents[colIndex] |= curCellMask", OBJECT_SIZE)}
		${UNROLL("level.rowCellContents[rowIndex] |= curCellMask", OBJECT_SIZE)}
		${UNROLL("level.mapCellContents |= curCellMask", OBJECT_SIZE)}
		return true;
	`

	return CACHE_CELLPATTERN_REPLACEFUNCTION[key] = new Function("level", "rule", "currentIndex", generatedFunctionSource("cellPatternReplace", fn));
}


let CACHE_MATCHCELLROW = {}
function generateMatchCellRow(OBJECT_SIZE, MOVEMENT_SIZE) {
	const fn = `'use strict';
	if ((${NOT_BITS_SET_IN_ARRAY("cellRowMask", "level.mapCellContents.data", OBJECT_SIZE)})||
	(${NOT_BITS_SET_IN_ARRAY("cellRowMask_Movements", "level.mapCellContents_Movements.data", MOVEMENT_SIZE)})) {
		return EMPTY_MATCH_RESULT;
	}
	let result=EMPTY_MATCH_RESULT;

	let xmin=0;
	let xmax=level.width;
	let ymin=0;
	let ymax=level.height;

    let len=cellRow.length;

    switch(direction) {
    	case 1://up
    	{
    		ymin+=(len-1);
    		break;
    	}
    	case 2: //down 
    	{
			ymax-=(len-1);
			break;
    	}
    	case 4: //left
    	{
    		xmin+=(len-1);
    		break;
    	}
    	case 8: //right
		{
			xmax-=(len-1);	
			break;
		}
    	default:
    	{
    		console.error("Unexpected direction: "+direction);
    	}
    }

    const horizontal=direction>2;
    const height=level.height;
    const objectsArr=level.objects;
    const movementsArr=level.movements;
    if (horizontal) {
		for (let y=ymin;y<ymax;y++) {
			if (${NOT_BITS_SET_IN_ARRAY("cellRowMask", "level.rowCellContents[y].data", OBJECT_SIZE)}
			|| ${NOT_BITS_SET_IN_ARRAY("cellRowMask_Movements", "level.rowCellContents_Movements[y].data", MOVEMENT_SIZE)}) {
				continue;
			}

			let i = xmin*height+y;
			for (let x=xmin;x<xmax;x++) {
				if (cellRowMatch(cellRow,i,d, objectsArr, movementsArr))
				{
					if (result===EMPTY_MATCH_RESULT) result=[];
					result.push(i);
				}
				i += height;
			}
		}
	} else {
		for (let x=xmin;x<xmax;x++) {
			if (${NOT_BITS_SET_IN_ARRAY("cellRowMask", "level.colCellContents[x].data", OBJECT_SIZE)}
			|| ${NOT_BITS_SET_IN_ARRAY("cellRowMask_Movements", "level.colCellContents_Movements[x].data", MOVEMENT_SIZE)}) {
				continue;
			}

			let i = x*height+ymin;
			for (let y=ymin;y<ymax;y++) {
				if (cellRowMatch(cellRow,i, d, objectsArr, movementsArr))
				{
					if (result===EMPTY_MATCH_RESULT) result=[];
					result.push(i);
				}
				i++;
			}
		}
	}

	return result;`
	if (fn in CACHE_MATCHCELLROW) {
		return CACHE_MATCHCELLROW[fn];
	}
	return CACHE_MATCHCELLROW[fn] = new Function("level", "direction", "cellRowMatch", "cellRow", "cellRowMask", "cellRowMask_Movements", "d", generatedFunctionSource("matchCellRow", fn));
}

let CACHE_MATCHCELLROWWILDCARD = {}
function generateMatchCellRowWildCard(OBJECT_SIZE, MOVEMENT_SIZE) {
	const fn = `'use strict';
	if ((${NOT_BITS_SET_IN_ARRAY("cellRowMask", "level.mapCellContents.data", OBJECT_SIZE)})||
	(${NOT_BITS_SET_IN_ARRAY("cellRowMask_Movements", "level.mapCellContents_Movements.data", MOVEMENT_SIZE)})) {
		return EMPTY_MATCH_RESULT;
	}
	let result=EMPTY_MATCH_RESULT;
	
	let xmin=0;
	let xmax=level.width;
	let ymin=0;
	let ymax=level.height;

	let len=cellRow.length-wildcardCount;//remove one to deal with wildcard
    switch(direction) {
    	case 1://up
    	{
    		ymin+=(len-1);
    		break;
    	}
    	case 2: //down 
    	{
			ymax-=(len-1);
			break;
    	}
    	case 4: //left
    	{
    		xmin+=(len-1);
    		break;
    	}
    	case 8: //right
		{
			xmax-=(len-1);	
			break;
		}
    	default:
    	{
    		console.error("Unexpected direction: "+direction);
    	}
    }

    const horizontal=direction>2;
    const height=level.height;
    const objectsArr=level.objects;
    const movementsArr=level.movements;
    if (horizontal) {
		for (let y=ymin;y<ymax;y++) {
			if (${NOT_BITS_SET_IN_ARRAY("cellRowMask", "level.rowCellContents[y].data", OBJECT_SIZE)}
			|| ${NOT_BITS_SET_IN_ARRAY("cellRowMask_Movements", "level.rowCellContents_Movements[y].data", MOVEMENT_SIZE)}) {
				continue;
			}

			let i = xmin*height+y;
			for (let x=xmin;x<xmax;x++) {
				let kmax;

				if (direction === 4) { //left
					kmax=x-len+2;
				} else if (direction === 8) { //right
					kmax=level.width-(x+len)+1;
				} else {
					console.error("Unexpected direction: "+direction);
				}

				if (wildcardCount===1) {
					{ const sub = cellRowMatch(cellRow,i,kmax,0, d, objectsArr, movementsArr); if (sub.length) { if (result===EMPTY_MATCH_RESULT) result=[]; result.push.apply(result, sub); } }
				} else {
					{ const sub = cellRowMatch(cellRow,i,kmax,0,kmax,0,kmax,0, d, objectsArr, movementsArr); if (sub.length) { if (result===EMPTY_MATCH_RESULT) result=[]; result.push.apply(result, sub); } }
				}
				i += height;
			}
		}
	} else {
		for (let x=xmin;x<xmax;x++) {
			if (${NOT_BITS_SET_IN_ARRAY("cellRowMask", "level.colCellContents[x].data", OBJECT_SIZE)}
			|| ${NOT_BITS_SET_IN_ARRAY("cellRowMask_Movements", "level.colCellContents_Movements[x].data", MOVEMENT_SIZE)}) {
				continue;
			}

			let i = x*height+ymin;
			for (let y=ymin;y<ymax;y++) {
				let kmax;

				if (direction === 2) { // down
					kmax=height-(y+len)+1;
				} else if (direction === 1) { // up
					kmax=y-len+2;
				} else {
					console.error("Unexpected direction: "+direction);
				}
				if (wildcardCount===1) {
					{ const sub = cellRowMatch(cellRow,i,kmax,0, d, objectsArr, movementsArr); if (sub.length) { if (result===EMPTY_MATCH_RESULT) result=[]; result.push.apply(result, sub); } }
				} else {
					{ const sub = cellRowMatch(cellRow,i,kmax,0, kmax,0, kmax,0, d, objectsArr, movementsArr); if (sub.length) { if (result===EMPTY_MATCH_RESULT) result=[]; result.push.apply(result, sub); } }
				}
				i++;
			}
		}
	}

	return result;`
	//function matchCellRowWildCard(direction, cellRowMatch, cellRow,cellRowMask,cellRowMask_Movements,d,wildcardCount) {
	if (fn in CACHE_MATCHCELLROWWILDCARD) {
		return CACHE_MATCHCELLROWWILDCARD[fn];
	}
	return CACHE_MATCHCELLROWWILDCARD[fn] = new Function("direction", "cellRowMatch", "cellRow", "cellRowMask", "cellRowMask_Movements", "d", "wildcardCount", generatedFunctionSource("matchCellRowWildCard", fn));
}

function generateTuples(lists) {
	let tuples = [[]];

	for (let i = 0; i < lists.length; i++) {
		const row = lists[i];
		const newtuples = [];
		for (let j = 0; j < row.length; j++) {
			let valtoappend = row[j];
			for (let k = 0; k < tuples.length; k++) {
				const tuple = tuples[k];
				const newtuple = tuple.concat([valtoappend]);
				newtuples.push(newtuple);
			}
		}
		tuples = newtuples;
	}
	return tuples;
}

function applyTwoRowTuples(rule, level, matches, delta) {
	const row0 = matches[0];
	const row1 = matches[1];
	const tuple = [null, null];
	let tupleIndex = 0;
	let result = false;

	for (let row1Index = 0; row1Index < row1.length; row1Index++) {
		tuple[1] = row1[row1Index];
		for (let row0Index = 0; row0Index < row0.length; row0Index++) {
			tuple[0] = row0[row0Index];
			let success = rule.applyAt(level, tuple, tupleIndex > 0, delta);
			result = success || result;
			tupleIndex++;
		}
	}

	return result;
}

Rule.prototype.findMatches = function () {
	if (!this.ruleMask.bitsSetInArray(level.mapCellContents.data))
		return EMPTY_MATCH_RESULT;

	const direction = this.direction;
	const delta = (((direction >> 3) & 1) - ((direction >> 2) & 1)) * level.height + ((direction >> 1) & 1) - (direction & 1);

	let matches = [];
	const cellRowMasks = this.cellRowMasks;
	const cellRowMasks_Movements = this.cellRowMasks_Movements;
	for (let cellRowIndex = 0; cellRowIndex < this.patterns.length; cellRowIndex++) {
		const cellRow = this.patterns[cellRowIndex];
		const matchFunction = this.cellRowMatches[cellRowIndex];
		let match;
		if (this.ellipsisCount[cellRowIndex] === 0) {
			match = state.matchCellRow(level, this.direction, matchFunction, cellRow, cellRowMasks[cellRowIndex], cellRowMasks_Movements[cellRowIndex], delta);
		} else { // ellipsiscount===1/2
			match = state.matchCellRowWildCard(this.direction, matchFunction, cellRow, cellRowMasks[cellRowIndex], cellRowMasks_Movements[cellRowIndex], delta, this.ellipsisCount[cellRowIndex]);
		}
		if (match.length === 0) {
			return EMPTY_MATCH_RESULT;
		} else {
			matches.push(match);
		}
	}
	return matches;
};

Rule.prototype.directional = function () {
	//Check if other rules in its rulegroup with the same line number.
	for (let i = 0; i < state.rules.length; i++) {
		const rg = state.rules[i];
		let copyCount = 0;
		for (let j = 0; j < rg.length; j++) {
			if (this.lineNumber === rg[j].lineNumber) {
				copyCount++;
			}
			if (copyCount > 1) {
				return true;
			}
		}
	}

	return false;
}

function IF(condition) {
	if (condition) {
		return "";
	} else {
		return "/*";
	}
}

function IF_LAZY(condition, fn) {
	if (condition) {
		return fn();
	} else {
		return "";
	}
}

function IF_ELSE_LAZY(condition, fn_if, fn_else) {
	if (condition) {
		return fn_if();
	} else {
		return fn_else();
	}
}

function ENDIF(condition) {
	if (condition) {
		return "";
	} else {
		return "*/";
	}
}
function ELSE(condition) {
	if (condition) {
		return "/*";
	} else {
		return "*/";
	}
}
function ENDELSE(condition) {
	if (condition) {
		return "*/";
	} else {
		return "";
	}
}

function FOR(start, end, fn) {
	let result = "";
	for (let i = start; i < end; i++) {
		result += fn(i);
	}
	return result;
}

let CACHE_RULE_APPLYAT = {}
Rule.prototype.generateApplyAt = function (patterns, ellipsisCount, OBJECT_SIZE, MOVEMENT_SIZE, skipOtherMatchRecheck) {
	//have to double check the cell rows still apply
	//(cf test ellipsis bug: rule matches two candidates, first replacement invalidates second).
	//only the variant matching the row's ellipsis count is emitted - dead variants would
	//just bloat the source that new Function has to parse.
	//
	//capture ordering in the generated code: Phase 5c-1 property aliases are captured
	//before Phase 7B-2b/5c-4 aggregate bindings, because property-attached aggregate
	//bindings need the captured alias layer to know where to read the source movement bit.
	const fn = `'use strict';
	if (check && ${!skipOtherMatchRecheck})
	{
	${FOR(0, patterns.length, cellRowIndex => {
		const rowEllipsisCount = ellipsisCount[cellRowIndex];
		if (rowEllipsisCount === 0) {
			return `
		{
				if ( ! this.cellRowMatches[${cellRowIndex}](
					this.patterns[${cellRowIndex}],
						tuple[${cellRowIndex}],
						delta, level.objects, level.movements
						) )
				return false
		}`;
		} else if (rowEllipsisCount === 1) {
			return `
		{
				if ( this.cellRowMatches[${cellRowIndex}](
						this.patterns[${cellRowIndex}],
						tuple[${cellRowIndex}][0],
						tuple[${cellRowIndex}][1]+1,
							tuple[${cellRowIndex}][1],
						delta, level.objects, level.movements
					).length === 0 )
					return false
		}`;
		} else {
			return `
		{
				if ( this.cellRowMatches[${cellRowIndex}](
						this.patterns[${cellRowIndex}],
						tuple[${cellRowIndex}][0],
						tuple[${cellRowIndex}][1]+tuple[${cellRowIndex}][2]+1,
							tuple[${cellRowIndex}][1]+tuple[${cellRowIndex}][2],
						tuple[${cellRowIndex}][1]+1,
							tuple[${cellRowIndex}][1],
						tuple[${cellRowIndex}][2]+1,
							tuple[${cellRowIndex}][2],
							delta, level.objects, level.movements
						).length === 0 )
					return false
		}`;
		}
	})}
	}

	if (this.propertyBindingsArr !== null) {
		this.capturePropertyBindings(level, tuple, delta);
	}
	if (this.aggregateBindingsArr !== null) {
		this.captureAggregateBindings(level, tuple, delta);
	}

    let result=false;
	let anyellipses=false;

	${FOR(0, patterns.length, cellRowIndex => {
		const preRow = patterns[cellRowIndex];
		return `
			{
				let ellipse_index=0;
				let currentIndex = ${ellipsisCount[cellRowIndex] > 0 ? `tuple[${cellRowIndex}][0]` : `tuple[${cellRowIndex}]`}
				${FOR(0, preRow.length, cellIndex => {
					if (preRow[cellIndex] === ellipsisPattern) {
						return `
						{
							const k = tuple[${cellRowIndex}][1+ellipse_index];
							ellipse_index++;
							anyellipses=true;
							currentIndex += delta*k;
						}`;
					}
					// Skip the function call entirely when the cell has no
					// replacement — saves one indirect call per non-mutating
					// cell across the inner apply loop.
					if (preRow[cellIndex].replacement === null) {
						return `currentIndex += delta;\n`;
					}
					return `
						{
							const preCell = this.patterns[${cellRowIndex}][${cellIndex}];
							result = preCell.replace(level,this, currentIndex) || result;
							currentIndex += delta;
						}
					`;
				})}
			}`
	}
	)}

	if (verbose_logging && result){
		let ruleDirection = dirMaskName[this.direction];
		if (!this.directional()){
			ruleDirection="";
		}

		let inspect_ID =  addToDebugTimeline(level,this.lineNumber);
		let gapMessage="";
		
		let logString = '<font color="green">Rule <a onclick="jumpToLine(' + this.lineNumber + ');" href="javascript:void(0);">' + this.lineNumber + '</a> ' + ruleDirection + ' applied' + gapMessage + '.</font>';
		consolePrint(logString,false,this.lineNumber,inspect_ID);
		
	}

    return result;
	`
	if (fn in CACHE_RULE_APPLYAT) {
		return CACHE_RULE_APPLYAT[fn];
	}
	return CACHE_RULE_APPLYAT[fn] = new Function("level", "tuple", "check", "delta", generatedFunctionSource("ruleApplyAt", fn));
};

Rule.prototype.tryApply = function (level) {
	const direction = this.direction;
	const delta = (((direction >> 3) & 1) - ((direction >> 2) & 1)) * level.height + ((direction >> 1) & 1) - (direction & 1);

	//get all cellrow matches
	let matches = this.findMatches(level);
	if (matches.length === 0) {
		return false;
	}

	let result = false;
	if (this.hasReplacements) {
		if (this.patterns.length === 1 && this.patterns[0].length === 1 &&
			this.ellipsisCount[0] === 0 && !verbose_logging &&
			this.propertyBindingsArr === null && this.aggregateBindingsArr === null) {
			const cell = this.patterns[0][0];
			for (const index of matches[0]) {
				result = cell.replace(level, this, index) || result;
			}
		} else if (this.rulePlanMetadata.row_count === 1) {
			let tuple = [null];
			let rowMatches = matches[0];
			for (let tupleIndex = 0; tupleIndex < rowMatches.length; tupleIndex++) {
				tuple[0] = rowMatches[tupleIndex];
				let shouldCheck = tupleIndex > 0;
				let success = this.applyAt(level, tuple, shouldCheck, delta);
				result = success || result;
			}
		} else if (this.rulePlanMetadata.row_count === 2) {
			result = applyTwoRowTuples(this, level, matches, delta);
		} else {
			let tuples = generateTuples(matches);
			for (let tupleIndex = 0; tupleIndex < tuples.length; tupleIndex++) {
				let tuple = tuples[tupleIndex];
				let shouldCheck = tupleIndex > 0;
				let success = this.applyAt(level, tuple, shouldCheck, delta);
				result = success || result;
			}
		}
	}

	// findMatches either returns [] (early return above) or one entry per row,
	// so reaching here implies matches.length > 0.
	this.queueCommands();
	return result;
};

Rule.prototype.queueCommands = function () {

	if (this.commands.length === 0) {
		return;
	}

	//commandQueue is an array of strings, message.commands is an array of array of strings (For messagetext parameter), so I search through them differently
	let preexisting_cancel = level.commandQueue.includes("cancel");
	let preexisting_restart = level.commandQueue.includes("restart");

	let currule_cancel = false;
	let currule_restart = false;
	for (let i = 0; i < this.commands.length; i++) {
		let cmd = this.commands[i][0];
		if (cmd === "cancel") {
			currule_cancel = true;
		} else if (cmd === "restart") {
			currule_restart = true;
		}
	}

	//priority cancel > restart > everything else
	//if cancel is the queue from other rules, ignore everything
	if (preexisting_cancel) {
		return;
	}
	//if restart is in the queue from other rules, only apply if there's a cancel present here
	if (preexisting_restart && !currule_cancel) {
		return;
	}

	//if you are writing a cancel or restart, clear the current queue
	if (currule_cancel || currule_restart) {
		level.commandQueue = [];
		level.commandQueueSourceRules = [];
		level.commandQueueMessage = "";
	}

	for (let i = 0; i < this.commands.length; i++) {
		const command = this.commands[i];
		let already = false;
		if (level.commandQueue.includes(command[0])) {
			continue;
		}
		level.commandQueue.push(command[0]);
		level.commandQueueSourceRules.push(this);

		if (verbose_logging) {
			const lineNumber = this.lineNumber;
			const ruleDirection = dirMaskName[this.direction];
			const logString = '<font color="green">Rule <a onclick="jumpToLine(' + lineNumber.toString() + ');"  href="javascript:void(0);">' + lineNumber.toString() + '</a> triggers command ' + command[0] + '.</font>';
			consolePrint(logString, false, lineNumber, null);
		}

		if (command[0] === 'message') {
			level.commandQueueMessage = command[1];
		}
	}
};

function showTempMessage() {
	keybuffer = [];
	textMode = true;
	titleScreen = false;
	quittingMessageScreen = false;
	messageselected = false;
	ignoreNotJustPressedAction = true;
	tryPlayShowMessageSound();
	drawMessageScreen();
	canvasResize();
}

function processOutputCommands(commands) {
	for (let i = 0; i < commands.length; i++) {
		let command = commands[i];
		if (command.charAt(1) === 'f') {//identifies sfxN
			tryPlaySimpleSound(command);
		}
		if (unitTesting === false) {
			if (command === 'message') {
				showTempMessage();
			}
		}
	}
}

function applyRandomRuleGroup(level, ruleGroup) {
	// Each rule contributes a contiguous range in the old flattened list.
	// Count that range without allocating the Cartesian product of its rows.
	const candidates = [];
	let total = 0;
	for (let ruleIndex = 0; ruleIndex < ruleGroup.length; ruleIndex++) {
		const rule = ruleGroup[ruleIndex];
		const matches = rule.findMatches(level);
		if (matches.length === 0) continue;

		let count = 1;
		for (let i = 0; i < matches.length; i++) count *= matches[i].length;
		if (count === 0) continue;
		// Snapshot row entries before another matcher can reuse its buffers.
		const rows = ruleIndex + 1 === ruleGroup.length ? matches : matches.map(row => row.slice());
		candidates.push({rule, rows, start: total});
		total += count;
	}

	if (total === 0) return false;
	if (!Number.isSafeInteger(total)) {
		throw new RangeError("Too many random rule matches to index exactly");
	}

	const selected = Math.floor(level.randomGen.uniform() * total);
	if (!(selected >= 0 && selected < total)) {
		// An invalid draw used to fail the array lookup. Do not silently
		// wrap it around to a valid tuple when taking the remainder below.
		throw new TypeError("Random rule draw outside [0, 1)");
	}
	let index = candidates.length - 1;
	while (candidates[index].start > selected) index--;
	const {rule, rows, start} = candidates[index];
	let offset = selected - start;
	// generateTuples varies row zero fastest. An ellipsis match is itself
	// an array, so select its complete entry just like a scalar tile index.
	const tuple = new Array(rows.length);
	for (let i = 0; i < rows.length; i++) {
		const row = rows[i];
		tuple[i] = row[offset % row.length];
		offset = Math.floor(offset / row.length);
	}
	const direction = rule.direction;
	const delta = (((direction >> 3) & 1) - ((direction >> 2) & 1)) * level.height + ((direction >> 1) & 1) - (direction & 1);
	const modified = rule.applyAt(level, tuple, false, delta);

	rule.queueCommands();

	return modified;
}


let _lastGroupWriteObjects = null;
let _lastGroupWriteMovements = null;

const WAKE_PRUNE_COUNTER_FIELDS = [
    'apply_rule_group_calls',
    'apply_rule_group_loops',
    'rule_checks',
    'certified_rule_checks',
    'uncertified_rule_checks',
    'movement_zero_checks',
    'certified_movement_overlap_checks',
    'certified_movement_overlap_hits',
    'object_overlap_checks',
    'object_overlap_hits',
    'try_apply_calls',
    'certified_try_apply_calls',
    'rule_changes',
    'certified_rule_changes',
    'skips',
    'certified_skips',
    'skip_loop_breaks',
    'try_fail_loop_breaks',
    'certified_write_updates',
    'uncertified_write_updates',
];
let _wakePruneCounters = null;

function createWakePruneCounterRecord() {
    const counters = {};
    for (let i = 0; i < WAKE_PRUNE_COUNTER_FIELDS.length; i++) {
        counters[WAKE_PRUNE_COUNTER_FIELDS[i]] = 0;
    }
    return counters;
}

function wakePruneCountersEnabled() {
    return typeof process !== 'undefined' && process.env
        && process.env.PUZZLESCRIPT_WAKE_PRUNE_COUNTERS === '1';
}

function resetWakePruneCounters() {
    _wakePruneCounters = createWakePruneCounterRecord();
    return _wakePruneCounters;
}

function getWakePruneCounters() {
    if (_wakePruneCounters === null) {
        resetWakePruneCounters();
    }
    const snapshot = {};
    for (let i = 0; i < WAKE_PRUNE_COUNTER_FIELDS.length; i++) {
        const field = WAKE_PRUNE_COUNTER_FIELDS[i];
        snapshot[field] = _wakePruneCounters[field] || 0;
    }
    return snapshot;
}

function inputSpecializedRuleGroup(ruleGroup) {
    return inputSpecializationActive
        && ruleGroup.inputSpecializationUseful === true
        && ruleGroup.inputSpecializedRuleSets
        ? ruleGroup.inputSpecializedRuleSets[_currentInputSlot]
        : ruleGroup;
}

function applyRuleGroupUnconditional(ruleGroup) {
    if (ruleGroup[0].isRandom) {
        _lastGroupWriteObjects.setZero();
        _lastGroupWriteMovements.setZero();
        const changed = applyRandomRuleGroup(level, ruleGroup);
        if (changed) {
            _lastGroupWriteObjects.ior(ruleGroup.groupWriteObjects);
            _lastGroupWriteMovements.ior(ruleGroup.groupWriteMovements);
        }
        return changed;
    }
    const MAX_LOOP_COUNT = 200;
    const activeRuleGroup = inputSpecializedRuleGroup(ruleGroup);
    const GROUP_LENGTH = activeRuleGroup.length;
    if (GROUP_LENGTH === 0) return false;
    const onePassGroup = GROUP_LENGTH === 1 && activeRuleGroup[0].skipSingleRuleGroupRescan;
    let hasChanges = false;
    let madeChangeThisLoop = true;
    let loopcount = 0;
    _lastGroupWriteObjects.setZero();
    _lastGroupWriteMovements.setZero();
    while (madeChangeThisLoop && loopcount++ < MAX_LOOP_COUNT) {
        madeChangeThisLoop = false;
        let consecutiveFailures = 0;
        for (let ruleIndex = 0; ruleIndex < GROUP_LENGTH; ruleIndex++) {
            const rule = activeRuleGroup[ruleIndex];
            if (rule.tryApply(level)) {
                madeChangeThisLoop = true;
                consecutiveFailures = 0;
            } else {
                consecutiveFailures++;
                if (consecutiveFailures === GROUP_LENGTH) break;
            }
        }
        if (madeChangeThisLoop) {
            hasChanges = true;
            if (verbose_logging) {
                debugger_turnIndex++;
                addToDebugTimeline(level, -2);
            }
        }
		// The compiler has proved that this rule's first scan reaches its
		// fixed point: an isolated cell has no overlapping tuples; otherwise
		// writes leave all match predicates unchanged. Replacements are fixed.
        if (onePassGroup) break;
    }
    if (loopcount > MAX_LOOP_COUNT) {
        logErrorCacheable("Got caught looping lots in a rule group :O", ruleGroup[0].lineNumber, true);
    }
    return hasChanges;
}

function applyRuleGroup(ruleGroup) {
    if (typeof process !== 'undefined' && process.env
        && process.env.PUZZLESCRIPT_INCREMENTAL_PRUNE === '0') {
        return applyRuleGroupUnconditional(ruleGroup);
    }
    if (ruleGroup[0].isRandom) {
        _lastGroupWriteObjects.setZero();
        _lastGroupWriteMovements.setZero();
        const changed = applyRandomRuleGroup(level, ruleGroup);
        if (changed) {
            _lastGroupWriteObjects.ior(ruleGroup.groupWriteObjects);
            _lastGroupWriteMovements.ior(ruleGroup.groupWriteMovements);
        }
        return changed;
    }
    const MAX_LOOP_COUNT = 200;
    const activeRuleGroup = inputSpecializedRuleGroup(ruleGroup);
    const GROUP_LENGTH = activeRuleGroup.length;
    if (GROUP_LENGTH === 0) {
        _lastGroupWriteObjects.setZero();
        _lastGroupWriteMovements.setZero();
        return false;
    }
    const onePassGroup = GROUP_LENGTH === 1 && activeRuleGroup[0].skipSingleRuleGroupRescan;
    let hasChanges = false;
    let madeChangeThisLoop = true;
    let loopcount = 0;

    let priorObjects = _allOnesObjects;
    let priorMovements = _allOnesMovements;
    let nextObjects = _changedObjects_a;
    let nextMovements = _changedMovements_a;
    let spareObjects = _changedObjects_b;
    let spareMovements = _changedMovements_b;

    _lastGroupWriteObjects.setZero();
    _lastGroupWriteMovements.setZero();
    const CERTIFIED_WAKE_PRUNE = typeof process !== 'undefined' && process.env
        && process.env.PUZZLESCRIPT_CERTIFIED_WAKE_PRUNE === '1';
    const wakePruneCounters = wakePruneCountersEnabled() ? (_wakePruneCounters || resetWakePruneCounters()) : null;
    if (wakePruneCounters) {
        wakePruneCounters.apply_rule_group_calls++;
    }

    while (madeChangeThisLoop && loopcount++ < MAX_LOOP_COUNT) {
        madeChangeThisLoop = false;
        nextObjects.setZero();
        nextMovements.setZero();
        let consecutiveFailures = 0;
        if (wakePruneCounters) {
            wakePruneCounters.apply_rule_group_loops++;
        }

        for (let ruleIndex = 0; ruleIndex < GROUP_LENGTH; ruleIndex++) {
            const rule = activeRuleGroup[ruleIndex];
            const PRUNE_INNER_LOOP = !(typeof process !== 'undefined' && process.env
                && process.env.PUZZLESCRIPT_INCREMENTAL_PRUNE === '0');
            const useCertifiedWakeMasks = CERTIFIED_WAKE_PRUNE
                && rule.hasCertifiedWakePruneMasks === true
                && rule.certifiedReadMovements
                && rule.certifiedWriteMovements;
            const readMovements = useCertifiedWakeMasks ? rule.certifiedReadMovements : rule.readMovements;
            let readMovementsCannotWake;
            if (wakePruneCounters) {
                wakePruneCounters.rule_checks++;
                if (useCertifiedWakeMasks) {
                    wakePruneCounters.certified_rule_checks++;
                    wakePruneCounters.certified_movement_overlap_checks++;
                    const movementWake = readMovements.anyBitsInCommon(priorMovements);
                    if (movementWake) {
                        wakePruneCounters.certified_movement_overlap_hits++;
                    }
                    readMovementsCannotWake = !movementWake;
                } else {
                    wakePruneCounters.uncertified_rule_checks++;
                    wakePruneCounters.movement_zero_checks++;
                    readMovementsCannotWake = readMovements.iszero();
                }
            } else {
                readMovementsCannotWake = useCertifiedWakeMasks
                    ? !readMovements.anyBitsInCommon(priorMovements)
                    : readMovements.iszero();
            }
            let skipRule = false;
            if (PRUNE_INNER_LOOP && !rule.forceAlwaysRun && readMovementsCannotWake) {
                const objectWake = rule.readObjects.anyBitsInCommon(priorObjects);
                if (wakePruneCounters) {
                    wakePruneCounters.object_overlap_checks++;
                    if (objectWake) {
                        wakePruneCounters.object_overlap_hits++;
                    }
                }
                skipRule = !objectWake;
            }
            if (skipRule) {
                if (wakePruneCounters) {
                    wakePruneCounters.skips++;
                    if (useCertifiedWakeMasks) {
                        wakePruneCounters.certified_skips++;
                    }
                }
                consecutiveFailures++;
                if (consecutiveFailures === GROUP_LENGTH) {
                    if (wakePruneCounters) {
                        wakePruneCounters.skip_loop_breaks++;
                    }
                    break;
                }
                continue;
            }
            if (wakePruneCounters) {
                wakePruneCounters.try_apply_calls++;
                if (useCertifiedWakeMasks) {
                    wakePruneCounters.certified_try_apply_calls++;
                }
            }
            if (rule.tryApply(level)) {
                madeChangeThisLoop = true;
                consecutiveFailures = 0;
                const writeMovements = useCertifiedWakeMasks ? rule.certifiedWriteMovements : rule.writeMovements;
                if (wakePruneCounters) {
                    wakePruneCounters.rule_changes++;
                    if (useCertifiedWakeMasks) {
                        wakePruneCounters.certified_rule_changes++;
                        wakePruneCounters.certified_write_updates++;
                    } else {
                        wakePruneCounters.uncertified_write_updates++;
                    }
                }
                nextObjects.ior(rule.writeObjects);
                nextMovements.ior(writeMovements);
                _lastGroupWriteObjects.ior(rule.writeObjects);
                _lastGroupWriteMovements.ior(writeMovements);
            } else {
                consecutiveFailures++;
                if (consecutiveFailures === GROUP_LENGTH) {
                    if (wakePruneCounters) {
                        wakePruneCounters.try_fail_loop_breaks++;
                    }
                    break;
                }
            }
        }

        if (madeChangeThisLoop) {
            hasChanges = true;
            if (verbose_logging) {
                debugger_turnIndex++;
                addToDebugTimeline(level, -2);
            }
        }

        if (onePassGroup) break;

        if (priorObjects === _allOnesObjects) {
            priorObjects = nextObjects;
            priorMovements = nextMovements;
            nextObjects = spareObjects;
            nextMovements = spareMovements;
        } else {
            const tmpO = priorObjects; priorObjects = nextObjects; nextObjects = tmpO;
            const tmpM = priorMovements; priorMovements = nextMovements; nextMovements = tmpM;
        }
    }

    if (loopcount > MAX_LOOP_COUNT) {
        logErrorCacheable("Got caught looping lots in a rule group :O",
                          ruleGroup[0].lineNumber, true);
    }
    return hasChanges;
}

function applyRules(rules, loopPoint, bannedGroup) {
    let loopPropagated = false;
    let loopCount = 0;
    let ruleGroupIndex = 0;
	let rulesChanged = false;
	const RULES_COUNT = rules.length;
    let inLoopCycle = false;
    let cumulativeAllOnes = true;
    _cumulativeChangedObjects.setZero();
    _cumulativeChangedMovements.setZero();
    while (ruleGroupIndex < RULES_COUNT) {
        // Apply rules if not banned
        if (!bannedGroup || !bannedGroup[ruleGroupIndex]) {
            const ruleGroup = rules[ruleGroupIndex];
            let groupChanged = false;
            // A.2 outer-loop group skip is wired (cumulative masks, groupRead*)
            // but disabled until cumulative tracking is sound on all loop games.
            const skipGroup = false;
            if (!skipGroup) {
                groupChanged = applyRuleGroup(ruleGroup);
                if (groupChanged) {
                    cumulativeAllOnes = false;
                    _cumulativeChangedObjects.ior(_lastGroupWriteObjects);
                    _cumulativeChangedMovements.ior(_lastGroupWriteMovements);
                }
            }
			rulesChanged = groupChanged || rulesChanged;
            loopPropagated = groupChanged || loopPropagated;
        }

        // Handle mid-sequence loop point
        if (loopPropagated && loopPoint[ruleGroupIndex] !== undefined) {
            ruleGroupIndex = loopPoint[ruleGroupIndex];
            loopPropagated = false;
            loopCount++;
            inLoopCycle = true;
            cumulativeAllOnes = true;
            
            if (loopCount > 200) {
                logErrorCacheable("got caught in an endless startloop...endloop vortex, escaping!", rules[ruleGroupIndex][0].lineNumber, true);
                break;
            }

            if (verbose_logging) {
                const { loopStartLine, loopEndLine } = rules[ruleGroupIndex][0];
                consolePrint(`Jumping from <a onclick="jumpToLine(${loopEndLine});" href="javascript:void(0);">ENDLOOP</a> to <a onclick="jumpToLine(${loopStartLine});" href="javascript:void(0);">STARTLOOP</a>.`);
                debugger_turnIndex++;
                addToDebugTimeline(level, -2);
            }
            continue;
        }

        ruleGroupIndex++;
        
        // Handle end-sequence loop point
        if (ruleGroupIndex === rules.length && loopPropagated && loopPoint[ruleGroupIndex] !== undefined) {
            ruleGroupIndex = loopPoint[ruleGroupIndex];
            loopPropagated = false;
            loopCount++;
            inLoopCycle = true;
            cumulativeAllOnes = true;
            
            if (loopCount > 200) {
                logErrorCacheable("got caught in an endless startloop...endloop vortex, escaping!", rules[ruleGroupIndex][0].lineNumber, true);
                break;
            }
            if (verbose_logging) {
                const { loopStartLine, loopEndLine } = rules[ruleGroupIndex][0];
                consolePrint(`Jumping from <a onclick="jumpToLine(${loopEndLine});" href="javascript:void(0);">ENDLOOP</a> to <a onclick="jumpToLine(${loopStartLine});" href="javascript:void(0);">STARTLOOP</a>.`);
            }
        }

        if (verbose_logging) {
            debugger_turnIndex++;
            addToDebugTimeline(level, -2);
        }
    }
	if (rulesChanged) {
		turnObjectsModified = true;
	}
	return rulesChanged;
}

let CACHE_RESOLVEMOVEMENTS = {}
function generate_resolveMovements(OBJECT_SIZE, MOVEMENT_SIZE,state) {
	const fn = `'use strict';
		const movementsArr = level.movements;
		let moved=true;
		while(moved){
			moved=false;
			for (let i=0;i<level.n_tiles;i++) {
				if (${FOR(0, MOVEMENT_SIZE, w => `${w ? ' && ' : ''}movementsArr[i${MOVEMENT_SIZE === 1 ? '' : '*' + MOVEMENT_SIZE}${w ? '+' + w : ''}] === 0`)}) {
					continue;
				}
				moved = state.repositionEntitiesAtCell(level,i) || moved;
			}
		}
		let doUndo=false;
	
		//Search for any rigidly-caused movements remaining
		for (let i=0;i<level.n_tiles;i++) {
			const movementMask = _m1;
			${LEVEL_GET_MOVEMENTS_INTO("i", "movementMask", MOVEMENT_SIZE)}
			if (${IS_NONZERO("movementMask", MOVEMENT_SIZE)}) {

				${IF_LAZY(state.rigid,()=>`
					let rigidMovementAppliedMask = level.rigidMovementAppliedMask[i];
				if (${IS_NONZERO("rigidMovementAppliedMask", MOVEMENT_SIZE)}) {
					${UNROLL("movementMask &= rigidMovementAppliedMask", MOVEMENT_SIZE)}
					if (${IS_NONZERO("movementMask", MOVEMENT_SIZE)}) 
				outer_area: {
						//find what layer was restricted
						${FOR(0,LAYER_COUNT,j=>`{
							let layerSection = ${GETSHIFTOR("movementMask", 0x1f, 5*j)};
							if (layerSection!==0) {
								//this is our layer!
								let rigidGroupIndexMask = level.rigidGroupIndexMask[i];
								let rigidGroupIndex = ${GETSHIFTOR("rigidGroupIndexMask", 0x1f, 5*j)};
								rigidGroupIndex--;//group indices start at zero, but are incremented for storing in the bitfield
								let groupIndex = state.rigidGroupIndex_to_GroupIndex[rigidGroupIndex];
								if (bannedGroup[groupIndex]!==true){
									bannedGroup[groupIndex]=true
									doUndo=true;
								}
								break outer_area;
							}
						}`)}
					}
				}`)}


				${IF_LAZY(state.sfx_MovementFailureMasks.length > 0, () => `
					const cellMask = level.getCellInto(i,_o6);
					for (let j=0;j<state.sfx_MovementFailureMasks.length;j++) {
						let o = state.sfx_MovementFailureMasks[j];
						let objectMask = o.objectMask;
			
						if (${ANY_BITS_IN_COMMON("cellMask", "objectMask", OBJECT_SIZE)} 
						&& ${ANY_BITS_IN_COMMON("o.directionMask","movementMask", MOVEMENT_SIZE)} 
					&& !level.sounds.cantMove.includes(o.seed)) {
						level.sounds.cantMove.push(o.seed);
					}
					}
				`)}

				${FOR(0, MOVEMENT_SIZE, j => `
					${LEVEL_MOVEMENT_WORD("i", MOVEMENT_SIZE, j)}=0;
				`)}
			}

			${IF_LAZY(state.rigid, () => `
				${SET_ZERO("level.rigidGroupIndexMask[i]")}
				${SET_ZERO("level.rigidMovementAppliedMask[i]")}
			`)}

		}
		return doUndo;
	`
	//	function resolveMovements(level, bannedGroup){
	if (fn in CACHE_RESOLVEMOVEMENTS) {
		return CACHE_RESOLVEMOVEMENTS[fn];
	}
	return CACHE_RESOLVEMOVEMENTS[fn] = new Function("level", "bannedGroup", generatedFunctionSource("resolveMovements", fn));
}

let _currentInputSlot = 5;
let inputSpecializationActive =
	!(typeof process !== 'undefined' && process.env
		&& process.env.PUZZLESCRIPT_INPUT_SPECIALIZATION === '0');

function setInputSpecializationActive(value) {
	inputSpecializationActive = value === true;
}

function getInputSpecializationActive() {
	return inputSpecializationActive;
}

function levelHasChanged(bak) {
	if (level.width !== bak.width || level.height !== bak.height || level.objects.length !== bak.dat.length) {
		return true;
	}
	for (let i = 0; i < level.objects.length; i++) {
		if (level.objects[i] !== bak.dat[i]) {
			return true;
		}
	}
	return false;
}

// A cached turn belongs to one board/game and one position in the random stream.
function takeAgainTurn(dir, dontModify, skipAgainProbe) {
	const pending = pendingAgainTurn;
	pendingAgainTurn = null;
	if (dontModify || skipAgainProbe || dir !== -1 || pending === null || pending.sourceLevel !== level ||
		pending.sourceState !== state || pending.sourceRandomGen !== RandomGen ||
		pending.sourceRandomRevision !== RandomGen._revision ||
		pending.verbose !== verbose_logging || levelHasChanged(pending.bak) ||
		(pending.debug && (pending.debug.startIndex !== debugger_turnIndex ||
			pending.debug.sourceTimeline !== debug_visualisation_array))) {
		return simulateInput(dir, RandomGen, skipAgainProbe);
	}

	// Use the current viewport for undo, and retain the old board as scratch space.
	const bak = backupLevel();
	againScratch = {state, level};
	level = pending.level;
	RandomGen = level.randomGen;
	turnObjectsModified = pending.turnObjectsModified;
	_currentInputSlot = 5;
	if (pending.debug) {
		debugger_turnIndex = pending.debug.endIndex;
		debug_visualisation_array = pending.debug.timeline;
	}
	for (const [print, args] of pending.logs) {
		print(...args);
	}
	return {bak, inputindex: dir, playerPositions: []};
}

function prepareAgainTurn() {
	const sourceLevel = level;
	const sourceObjectsModified = turnObjectsModified;
	const sourceInputSlot = _currentInputSlot;
	const sourceMessageText = messagetext;
	const previousConsoleCapture = consoleCapture;
	const logs = [];
	const debug = verbose_logging ? {
		startIndex: debugger_turnIndex,
		timeline: debug_visualisation_array
	} : null;

	try {
		const scratch = againScratch;
		againScratch = null;
		if (scratch !== null && scratch.state === state &&
			scratch.level.width === sourceLevel.width && scratch.level.height === sourceLevel.height &&
			scratch.level.layerCount === sourceLevel.layerCount) {
			level = scratch.level;
			level.lineNumber = sourceLevel.lineNumber;
			level.objects.set(sourceLevel.objects);
			level.movements.fill(0);
			level.rowColMasksValid = false;
			if (state.rigid) {
				for (let i = 0; i < level.n_tiles; i++) {
					level.rigidMovementAppliedMask[i].setZero();
					level.rigidGroupIndexMask[i].setZero();
				}
			}
		} else {
			level = sourceLevel.clone();
			RebuildLevelArrays();
		}
		level.commandQueue = [];
		level.commandQueueSourceRules = [];
		consoleCapture = logs;
		if (debug) {
			debug_visualisation_array = debug.timeline.slice();
		}

		const {bak} = simulateInput(-1, RandomGen.clone());
		const commands = level.commandQueue;
		const shouldRun = commands.includes('cancel') ? commands.length > 1 :
			levelHasChanged(bak) || commands.includes('win') || commands.includes('restart');
		if (!shouldRun) {
			againScratch = {state, level};
			return null;
		}
		return {
			bak, level, sourceLevel, sourceState: state, sourceRandomGen: RandomGen,
			sourceRandomRevision: RandomGen._revision,
			turnObjectsModified,
			verbose: verbose_logging, logs,
			debug: debug && {startIndex: debug.startIndex, endIndex: debugger_turnIndex,
				sourceTimeline: debug.timeline, timeline: debug_visualisation_array}
		};
	} finally {
		level = sourceLevel;
		turnObjectsModified = sourceObjectsModified;
		_currentInputSlot = sourceInputSlot;
		messagetext = sourceMessageText;
		consoleCapture = previousConsoleCapture;
		if (debug) {
			debugger_turnIndex = debug.startIndex;
			debug_visualisation_array = debug.timeline;
		}
	}
}

// Run rules and resolve movement without executing commands or changing history.
function simulateInput(dir, randomGen = RandomGen, skipAgainProbe) {
	level.randomGen = randomGen;
	level.commandQueueMessage = "";

	let bak = backupLevel();
	turnObjectsModified = false;
	let inputindex = dir;
	_currentInputSlot = inputindex >= 0 ? inputindex : 5;
	let playerPositions = [];

	if (verbose_logging) {
		debugger_turnIndex++;
		addToDebugTimeline(level, -2); // pre-movement-applied debug state
	}

	if (dir >= 0) {
		switch (dir) {
			case 0: // up
				dir = 0b00001;
				break;
			case 1: // left
				dir = 0b00100;
				break;
			case 2: // down
				dir = 0b00010;
				break;
			case 3: // right
				dir = 0b01000;
				break;
			case 4: // action
				dir = 0b10000;
				break;
		}
		playerPositions = startMovement(dir);
	}

	if (verbose_logging) {
		consolePrint('Applying rules');
		let inspect_ID = addToDebugTimeline(level, -1);
		if (dir === -1) {
			consolePrint(`Turn starts with no input.`, false, null, inspect_ID);
		} else {
			consolePrint(`Turn starts with input of ${['up', 'left', 'down', 'right', 'action'][inputindex]}.`, false, null, inspect_ID);
		}
	}

	// Initialize the variables we make use of in the course of our turn
	let bannedGroup = [];
	level.commandQueue = [];
	level.commandQueueSourceRules = [];
	let rigidloop = false;
	//startState is only read by the rigid-body trackback below, and
	//resolveMovements can only request an undo when the game has rigid rules -
	//skip the full level snapshot otherwise.
	const startState = state.rigid ? {
		objects: new Int32Array(level.objects),
		movements: new Int32Array(level.movements),
		rigidGroupIndexMask: level.rigidGroupIndexMask.concat([]),
		rigidMovementAppliedMask: level.rigidMovementAppliedMask.concat([]),
		commandQueue: [],
		commandQueueSourceRules: []
	} : null;
	if (!level.sounds || level.sounds.created.data.length !== STRIDE_OBJ) {
		level.sounds = {created: new BitVec(STRIDE_OBJ), destroyed: new BitVec(STRIDE_OBJ), canMove: [], cantMove: []};
	}
	level.sounds.created.setZero();
	level.sounds.destroyed.setZero();
	level.sounds.canMove = [];
	level.sounds.cantMove = [];
	//rowColMasksValid is set by callers that have just computed exact masks for
	//the current board (the solver's restore path, which fuses the rebuild into
	//its snapshot copy); it is one-shot - the masks accumulate conservatively
	//during the turn, so the next turn must rebuild.
	if (!level.rowColMasksValid) {
		state.calculateRowColMasks(level);
	}
	level.rowColMasksValid = false;
	let alreadyResolved = [];

	// The main loop (dominated by rigid, but if you ignore that nonsense, it's
	// not too complicated)!
	let i = 0;
	do {
		rigidloop = false;
		i++;

		//everything outside of these two lines in this loop is rigid-body nonsense
		if (applyRules(state.rules, state.loopPoint, bannedGroup)) {
			turnObjectsModified = true;
		}
		let shouldUndo = state.resolveMovements(level, bannedGroup);
		if (skipAgainProbe && level.sounds.canMove.length > 0) {
			turnObjectsModified = true;
		}

		if (shouldUndo) {
			rigidloop = true;

			// trackback
			if (IDE) {
				let newBannedGroups = [];
				for (let key in bannedGroup) {
					if (!alreadyResolved.includes(key)) {
						newBannedGroups.push(key);
						alreadyResolved.push(key);
					}
				}
				let bannedLineNumbers = newBannedGroups.map(rgi => state.rules[rgi][0].lineNumber);
				let ts = bannedLineNumbers.length > 1 ? "lines " : "line ";
				ts += bannedLineNumbers.map(ln => `<a onclick="jumpToLine(${ln});" href="javascript:void(0);">${ln}</a>`).join(", ");
				consolePrint(`Rigid movement application failed in rule-Group starting from ${ts}, and will be disabled in resimulation. Rolling back...`);
			}
				level.objects.set(startState.objects);
				level.movements.set(startState.movements);
				level.rigidGroupIndexMask = startState.rigidGroupIndexMask.slice();
				level.rigidMovementAppliedMask = startState.rigidMovementAppliedMask.slice();
				level.commandQueue = startState.commandQueue.slice();
				level.commandQueueSourceRules = startState.commandQueueSourceRules.slice();
				if (level.solverZobristRecompute) {
					level.solverZobristRecompute();
				}
				level.sounds.created.setZero();
			level.sounds.destroyed.setZero();
			level.sounds.canMove = [];
			// CAN'T MOVE SHOULD BE KEPT - it's not perfect, but more often than not, 
			// the thing that can't move is the rigid body, and we want to keep that information, 
			// not clear it.

			if (verbose_logging && rigidloop && i > 0) {
				consolePrint('Relooping through rules because of rigid.');
				debugger_turnIndex++;
				addToDebugTimeline(level, -2); // pre-movement-applied debug state
			}

		} else {
			if (verbose_logging) {
				let eof_idx = debug_visualisation_array[debugger_turnIndex].length + 1;
				let inspect_ID = addToDebugTimeline(level, eof_idx);
				consolePrint(`Processed movements.`, false, null, inspect_ID);

				if (state.lateRules.length > 0) {
					debugger_turnIndex++;
					addToDebugTimeline(level, -2); // pre-movement-applied debug state
					consolePrint('Applying late rules');
				}
			}
			if (applyRules(state.lateRules, state.lateLoopPoint)) {
				turnObjectsModified = true;
			}
		}
	} while (i < 50 && rigidloop);

	if (level.commandQueue.length > 0) {
		turnObjectsModified = true;
	}

	if (i >= 50) {
		consolePrint("Looped through 50 times, gave up.  too many loops!");
	}

	return {bak, inputindex, playerPositions};
}

/* returns a bool indicating if anything changed */
function processInput(dir, dontDoWin, dontModify, skipAgainProbe) {
	// Preserve ordinary AGAIN decisions/win checks, while keeping solver-owned
	// level objects stable for incremental hashes and external undo scratch.
	const solverFastPath = !!skipAgainProbe;
	skipAgainProbe = false;
	againing = false;
	if (textMode || titleScreen || !level || !Number.isInteger(level.n_tiles)) {
		resetAgain();
		return false;
	}
	const {bak, inputindex, playerPositions} = takeAgainTurn(dir, dontModify, solverFastPath);

	// Post move stuff
	if (playerPositions.length > 0 && state.metadata.require_player_movement !== undefined) {
		let somemoved = false;
		for (let i = 0; i < playerPositions.length; i++) {
			let pos = playerPositions[i];
			let val = level.getCell(pos);
			if (state.playerMask[1].bitsClearInArray(val.data)) {
				somemoved = true;
				break;
			}
		}
		if (somemoved === false) {
			if (verbose_logging) {
				consolePrint('require_player_movement set, but no player movement detected, so cancelling turn.');
				consoleCacheDump();
			}
			addUndoState(bak);
			DoUndo(true, false);
			messagetext = "";
			textMode = false;
			tick_lazy_function_generation(false);
			return false;
		}
	}

	// Factorized command-queue processing
	let modified = processCommandQueue(bak, dontModify, dontDoWin, inputindex, skipAgainProbe);

	if (verbose_logging) {
		consoleCacheDump();
	}
	if (winning) {
		resetAgain();
	}

	return modified;
}

function playSounds(sounds) {
	for (const seed of sounds.cantMove) {
		playSound(seed);
	}
	for (const seed of sounds.canMove) {
		playSound(seed);
	}
	for (const entry of state.sfx_CreationMasks) {
		if (sounds.created.anyBitsInCommon(entry.objectMask)) {
			playSound(entry.seed);
		}
	}
	for (const entry of state.sfx_DestructionMasks) {
		if (sounds.destroyed.anyBitsInCommon(entry.objectMask)) {
			playSound(entry.seed);
		}
	}
}

function processCommandQueue(bak, dontModify, dontDoWin, inputDir, skipAgainProbe) {
	if (level.commandQueue.some(command => command === 'message' || command === 'cancel' || command === 'restart')) {
		messagetext = level.commandQueueMessage;
	}

	// Process CANCEL command
	const cancelIndex = level.commandQueue.indexOf('cancel');
	if (cancelIndex >= 0) {
		if (verbose_logging) {
			consoleCacheDump();
			let cancelRule = level.commandQueueSourceRules[cancelIndex];
			consolePrintFromRule('CANCEL command executed, cancelling turn.', cancelRule, true);
		}
		if (!dontModify) {
			processOutputCommands(level.commandQueue);
		}
		let commandsLeft = level.commandQueue.length > 1;
		addUndoState(bak);
		DoUndo(true, false);
		tryPlayCancelSound();
		return commandsLeft;
	}

	// Process RESTART command
	const restartIndex = level.commandQueue.indexOf('restart');
	if (restartIndex >= 0) {
		const deferRestart = !unitTesting && !restarting && level.commandQueue.includes('message');
		if (verbose_logging) {
			let r = level.commandQueueSourceRules[restartIndex];
			if (restarting) {
				logWarning('RESTART command ignored because a restart is already in progress.', r.lineNumber, true);
			} else if (deferRestart) {
				consolePrintFromRule('RESTART command will execute after its message is dismissed.', r);
			} else {
				consolePrintFromRule('RESTART command executed, reverting to restart state.', r);
			}
			consoleCacheDump();
		}
		if (!dontModify) {
			processOutputCommands(level.commandQueue);
		}
		addUndoState(bak);
		if (!dontModify) {
			if (deferRestart) {
				// Keep the restart queued while its message is displayed.
				return true;
			}
			DoRestart(true);
		}
	}

	// Check for modifications comparing level.objects to backup
	let modified = false;
	if (turnObjectsModified) {
		for (let i = 0; i < level.objects.length; i++) {
			if (level.objects[i] !== bak.dat[i]) {
				if (dontModify) {
					if (verbose_logging) {
						consoleCacheDump();
					}
					addUndoState(bak);
					DoUndo(true, false);
					return true;
				} else {
					if (inputDir !== -1) {
						addUndoState(bak);
					} else if (backups.length > 0) {
						backups[backups.length - 1] = unconsolidateDiff(backups[backups.length - 1], bak);
					}
					modified = true;
				}
				break;
			}
		}
	}

	// When dontModify is set, also check for win or restart commands.
	if (dontModify && (level.commandQueue.includes('win') || level.commandQueue.includes('restart'))) {
		return true;
	}

	if (!dontModify) {
		// Play failure/movement sounds as needed.
		playSounds(level.sounds);
		processOutputCommands(level.commandQueue);
	}

	// If not in text mode, check for win conditions.
	if (textMode === false) {
		if (dontDoWin === undefined) {
			dontDoWin = false;
		}
		checkWin(dontDoWin, skipAgainProbe);
	}

	// If not winning, process checkpoints and AGAIN command.
	if (!winning) {
		let checkpointIndex = level.commandQueue.indexOf('checkpoint');
		// A speculative AGAIN turn must not change the restart state or storage.
		if (!dontModify && checkpointIndex >= 0) {
			if (verbose_logging) {
				let r = level.commandQueueSourceRules[checkpointIndex];
				consolePrintFromRule('CHECKPOINT command executed, saving current state to the restart state.', r);
			}
			restartTarget = level4Serialization();
			restartTargetIsCheckpoint = true;
			let backupStr = JSON.stringify(restartTarget);
			storage_set(document.URL + '_checkpoint', backupStr);
			storage_set(document.URL, curlevel);
		}

		let againIndex = level.commandQueue.indexOf('again');
		if (againIndex >= 0 && modified) {
			let r = level.commandQueueSourceRules[againIndex];
			// Function-backed RNGs own external state that cannot be cloned. Schedule
			// conservatively, as the solver does, and draw only on the actual turn.
			if (skipAgainProbe || (!dontModify && RandomGen._state === null)) {
				if (verbose_logging) {
					consolePrintFromRule('AGAIN command executed, with changes detected - will execute another turn.', r);
				}
				againing = true;
				timer = 0;
			} else if (!dontModify) {
				pendingAgainTurn = prepareAgainTurn();
				if (pendingAgainTurn !== null) {
					if (verbose_logging) {
						consolePrintFromRule('AGAIN command executed, with changes detected - will execute another turn.', r);
					}
					againing = true;
					timer = 0;
				} else if (verbose_logging) {
					consolePrintFromRule("AGAIN command not executed, it wouldn't make any changes.", r);
				}
			}
		}
	}

	if (verbose_logging) {
		consolePrint('Turn complete');
	}

	// Dismissing a rule message checks this queue for its explicit win.
	// Suppressed wins (including initialization and editor turns) must expire now.
	let winIndex = level.commandQueue.indexOf('win');
	if (!dontModify && !dontDoWin && !levelEditorOpened && textMode &&
		level.commandQueue.includes('message') && winIndex >= 0) {
		level.commandQueueSourceRules = [level.commandQueueSourceRules[winIndex]];
		level.commandQueue = ['win'];
	} else {
		level.commandQueue = [];
		level.commandQueueSourceRules = [];
	}
	return modified;
}

function checkWin(dontDoWin, solverFastPath) {

	if (levelEditorOpened) {
		dontDoWin = true;
	}

	if (level.commandQueue.includes('win')) {
		if (runrulesonlevelstart_phase) {
			consolePrint("Win Condition Satisfied (However this is in the run_rules_on_level_start rule pass, so I'm going to ignore it for you.  Why would you want to complete a level before it's already started?!)");
		} else {
			consolePrint("Win Condition Satisfied");
		}
		if (!dontDoWin) {
			DoWin();
		}
		return;
	}

	if (state.winconditions.length === 0) {
		return false;
	}

	// Solver harness sets skipAgainProbe; gameplay/editor omit it. Skip the
	// full wincondition tile scan only on provably clean solver turns.
	if (solverFastPath && !turnObjectsModified) {
		return false;
	}

	let won = false;

	let passed = true;
	const WINCONDITIONS_LENGTH = state.winconditions.length;
	for (let wcIndex = 0; wcIndex < WINCONDITIONS_LENGTH; wcIndex++) {
		let wincondition = state.winconditions[wcIndex];
		let filter1 = wincondition[1];
		let filter2 = wincondition[2];
		let aggr1 = wincondition[4];
		let aggr2 = wincondition[5];

		let rulePassed = true;

		//branch on the aggregate flags inline rather than routing every tile
		//through per-condition closures
		const n_tiles = level.n_tiles;
		switch (wincondition[0]) {
			case -1://NO
				{
					for (let i = 0; i < n_tiles; i++) {
						if ((aggr1 ? maskAggregateMatchesAtTile(filter1, i) : maskAnyMatchesAtTile(filter1, i)) &&
							(aggr2 ? maskAggregateMatchesAtTile(filter2, i) : maskAnyMatchesAtTile(filter2, i))) {
							rulePassed = false;
							break;
						}
					}

					break;
				}
			case 0://SOME
				{
					let passedTest = false;
					for (let i = 0; i < n_tiles; i++) {
						if ((aggr1 ? maskAggregateMatchesAtTile(filter1, i) : maskAnyMatchesAtTile(filter1, i)) &&
							(aggr2 ? maskAggregateMatchesAtTile(filter2, i) : maskAnyMatchesAtTile(filter2, i))) {
							passedTest = true;
							break;
						}
					}
					if (passedTest === false) {
						rulePassed = false;
					}
					break;
				}
			case 1://ALL
				{
					for (let i = 0; i < n_tiles; i++) {
						if ((aggr1 ? maskAggregateMatchesAtTile(filter1, i) : maskAnyMatchesAtTile(filter1, i)) &&
							!(aggr2 ? maskAggregateMatchesAtTile(filter2, i) : maskAnyMatchesAtTile(filter2, i))) {
							rulePassed = false;
							break;
						}
					}
					break;
				}
		}
		if (rulePassed === false) {
			passed = false;
		}
	}
	won = passed;

	if (won) {
		if (runrulesonlevelstart_phase) {
			consolePrint("Win Condition Satisfied (However this is in the run_rules_on_level_start rule pass, so I'm going to ignore it for you.  Why would you want to complete a level before it's already started?!)");
		} else {
			consolePrint("Win Condition Satisfied");
		}
		if (!dontDoWin) {
			DoWin();
		}
	}
}

function DoWin() {
	if (winning) {
		return;
	}
	resetAgain();
	tryPlayEndLevelSound();
	if (unitTesting) {
		nextLevel();
		return;
	}

	winning = true;
	timer = 0;
}

function nextLevel() {
	const startedInTextMode = textMode;
	resetAgain();
	messagetext = "";
	if (state && state.levels && (curlevel > state.levels.length)) {
		curlevel = state.levels.length - 1;
	}

	ignoreNotJustPressedAction = true;
	if (titleScreen) {
		if (titleSelection === 0) {
			//new game
			curlevel = 0;
			curlevelTarget = null;
		}
		if (curlevelTarget !== null) {
			loadLevelFromStateTarget(state, curlevel, curlevelTarget);
		} else {
			loadLevelFromState(state, curlevel);
		}
	} else {
		if (curlevel < (state.levels.length - 1)) {
			curlevel++;
			curlevelTarget = null;
			textMode = false;
			tick_lazy_function_generation(false);
			tick_lazy_function_generation(false);
			titleScreen = false;
			quittingMessageScreen = false;
			messageselected = false;
			loadLevelFromState(state, curlevel);			
		} else {
			try {
				storage_remove(document.URL);
				storage_remove(document.URL + '_checkpoint');
			} catch (ex) {
				console.warn("Failed to clear save data:", ex);
			}

			curlevel = 0;
			curlevelTarget = null;
			goToTitleScreen();
			tryPlayEndGameSound();
		}
		//continue existing game
	}
	// Inputs dismissing titles/messages are not part of the board recording.
	if (startedInTextMode) clearInputHistory();
	try {
		storage_set(document.URL, curlevel);
		if (curlevelTarget !== null) {
			restartTarget = level4Serialization();
			restartTargetIsCheckpoint = true;
			let backupStr = JSON.stringify(restartTarget);
			storage_set(document.URL + '_checkpoint', backupStr);
		} else {
			storage_remove(document.URL + "_checkpoint");
		}
	} catch (ex) {
		console.warn("Failed to save progress:", ex);
	}

	if (state !== undefined && state.metadata.flickscreen !== undefined) {
		oldflickscreendat = [0, 0, Math.min(state.metadata.flickscreen[0], level.width), Math.min(state.metadata.flickscreen[1], level.height)];
	}
	canvasResize();
}

function goToTitleScreen() {
	resetAgain();
	messagetext = "";
	titleScreen = true;
	textMode = true;
	doSetupTitleScreenLevelContinue();
	titleSelection = showContinueOptionOnTitleScreen() ? 1 : 0;
	generateTitleScreen();
	if (canvas !== null) {//otherwise triggers error in cat bastard test
		regenSpriteImages();
	}
}

let CACHE_RULE_FINDMATCHES = {}
Rule.prototype.generateFindMatchesFunction = function () {
	let fn = '';

	// Initial mask check
	fn += `if (${NOT_BITS_SET_IN_ARRAY("this.ruleMask", "level.mapCellContents.data", STRIDE_OBJ)}) return EMPTY_MATCH_RESULT;\n`;
	fn += 'const direction = this.direction;\n';
	fn += 'const d = (((direction >> 3) & 1) - ((direction >> 2) & 1)) * level.height + ((direction >> 1) & 1) - (direction & 1);\n';
	fn += 'const matches = [];\n';

	// Unroll the pattern matching loop
	for (let i = 0; i < this.patterns.length; i++) {
		fn += `let match${i};\n`;

		// Generate specialized matching code based on ellipsis count
		if (this.ellipsisCount[i] === 0) {
			fn += `match${i} = state.matchCellRow(level,this.direction, this.cellRowMatches[${i}], ` +
				`this.patterns[${i}], this.cellRowMasks[${i}], ` +
				`this.cellRowMasks_Movements[${i}], d);\n`;
		} else if (this.ellipsisCount[i] === 1) {
			fn += `match${i} = state.matchCellRowWildCard(this.direction, this.cellRowMatches[${i}], ` +
				`this.patterns[${i}], this.cellRowMasks[${i}], ` +
				`this.cellRowMasks_Movements[${i}], d, 1);\n`;
		} else { // ellipsisCount === 2
			fn += `match${i} = state.matchCellRowWildCard(this.direction, this.cellRowMatches[${i}], ` +
				`this.patterns[${i}], this.cellRowMasks[${i}], ` +
				`this.cellRowMasks_Movements[${i}], d, 2);\n`;
		}

		// Early return if no matches
		fn += `if (match${i}.length === 0) return EMPTY_MATCH_RESULT;\n`;
		fn += `matches.push(match${i});\n`;
	}

	fn += 'return matches;';

	if (fn in CACHE_RULE_FINDMATCHES) {
		return CACHE_RULE_FINDMATCHES[fn];
	}
	return CACHE_RULE_FINDMATCHES[fn] = new Function('level', generatedFunctionSource("ruleFindMatches", fn));
}
