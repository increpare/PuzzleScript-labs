'use strict';

// Compiler-global semantic prefix. Keep rules as source arrays for analysis and
// canonicalization; callers validate the original source through the full compiler.
function psCompileSemantic(str, includeWinConditions = true, optimizationOptions, optimizerAPI) {
    resetParserErrorState();
    compiling = true;
    try {
        const optimizer = optimizationOptions && optimizationOptions.staticAnalysisReport
            ? optimizerAPI.createSolverOptimizationHook(
                optimizationOptions.staticAnalysisReport,
                optimizationOptions.passes || {}
            )
            : null;
        const processor = new codeMirrorFn();
        const state = processor.startState();
        state.canonicalExecutionOrder = !!(optimizationOptions && optimizationOptions.canonicalExecutionOrder);
        const lines = str.split('\n');
        for (let i = 0; i < lines.length; i++) {
            const ss = new CodeMirror.StringStream(lines[i], 4);
            do {
                processor.token(ss, state);
            } while (ss.eol() === false);
        }

        if (!isObjectDefined(state, "player")) {
            logErrorNoLine("Error, didn't find any object called player, either in the objects section, or the legends section. There must be a player!");
        }
        if (!isObjectDefined(state, "background")) {
            logErrorNoLine("Error, didn't find any object called background, either in the objects section, or the legends section. There must be a background!");
        }
        if (state.collisionLayers.length === 0) {
            logError("No collision layers defined.  All objects need to be in collision layers.");
            return {
                state: null,
                errorCount: errorCount,
                errorStrings: errorStrings.slice()
            };
        }

        generateExtraMembers(state);
        generateMasks(state);
        state.backgroundMask = getMaskFromName(state, 'background');
        levelsToArray(state);
        rulesToArray(state);
        if (state.invalid > 0) {
            return {
                state: null,
                errorCount: errorCount,
                errorStrings: errorStrings.slice()
            };
        }
        if (optimizer) {
            cacheAllRuleNames(state);
            removeDuplicateRules(state);
            optimizer(state);
            state.backgroundMask = getMaskFromName(state, 'background');
        }
        if (includeWinConditions) {
            processWinConditions(state);
        }
        checkObjectsAreLayered(state);

        return {
            state: state,
            errorCount: errorCount,
            errorStrings: errorStrings.slice()
        };
    } catch (error) {
        const message = error && error.message ? error.message : String(error);
        if (message !== "Too many errors/warnings; aborting compilation.") {
            throw error;
        }
        const errors = errorStrings.slice();
        if (errors.indexOf(message) < 0) {
            errors.push(message);
        }
        return {
            state: null,
            errorCount: errorCount > 0 ? errorCount : errors.length,
            errorStrings: errors,
            thrown: true
        };
    } finally {
        compiling = false;
    }
}

function psCompileValidateState(str, includeWinConditions) {
    // Both Node and MIS validate through checkObjectsAreLayered. The engine
    // can reject a rule during rulesToMask, collapseRules or rigid grouping
    // even after semantic compilation succeeds. Use a separate state because
    // rulesToMask replaces the rule arrays the analyser needs with CellPatterns.
    resetParserErrorState();
    compiling = true;
    try {
        const processor = new codeMirrorFn();
        const state = processor.startState();
        const lines = str.split('\n');
        for (let i = 0; i < lines.length; i++) {
            const ss = new CodeMirror.StringStream(lines[i], 4);
            do {
                processor.token(ss, state);
                if (errorCount > MAX_ERRORS) {
                    return { state: null, errorCount: errorCount, errorStrings: errorStrings.slice() };
                }
            } while (ss.eol() === false);
        }
        if (!isObjectDefined(state, "player")) {
            logErrorNoLine("Error, didn't find any object called player, either in the objects section, or the legends section. There must be a player!");
        }
        if (!isObjectDefined(state, "background")) {
            logErrorNoLine("Error, didn't find any object called background, either in the objects section, or the legends section. There must be a background!");
        }
        if (state.collisionLayers.length === 0) {
            logError("No collision layers defined.  All objects need to be in collision layers.");
            return { state: null, errorCount: errorCount, errorStrings: errorStrings.slice() };
        }
        generateExtraMembers(state);
        generateMasks(state);
        ensureNameMembershipSets(state);
        levelsToArray(state);
        rulesToArray(state);
        if (state.invalid > 0) {
            return { state: null, errorCount: errorCount, errorStrings: errorStrings.slice() };
        }
        cacheAllRuleNames(state);
        removeDuplicateRules(state);
        pluginOptimizationHook(state);
        rulesToMask(state);
        arrangeRulesByGroupNumber(state);
        collapseRules(state.rules, state);
        collapseRules(state.lateRules, state);
        generateRigidGroupList(state);
        if (includeWinConditions !== false) {
            processWinConditions(state);
        }
        checkObjectsAreLayered(state);
        // The gate stops here, at the last pass that can change the
        // rule/object/win-condition model the analyzer reasons about.
        // loadFile's remaining tail -- twiddleMetaData, generateLoopPoints,
        // generateSoundData, formatHomePage, addSpecializedFunctions -- is
        // intentionally NOT run. Those passes only diagnose presentation /
        // audio / metadata (dimensions, loop-bracket pairing, sound
        // declarations, homepage colors) and emit pure codegen; none of it
        // feeds the analyzer's model. Crucially, the real engine still PLAYS
        // a game whose only errors come from them (errorCount stays within
        // MAX_ERRORS and loadFile returns a non-null state), so running them
        // here would reject games the engine accepts and the analyzer can
        // soundly analyze. See STATIC_ANALYSIS_SOUNDNESS.md.
        return { state: state, errorCount: errorCount, errorStrings: errorStrings.slice() };
    } catch (error) {
        const message = error && error.message ? error.message : String(error);
        if (message !== "Too many errors/warnings; aborting compilation.") {
            throw error;
        }
        const errors = errorStrings.slice();
        if (errors.indexOf(message) < 0) {
            errors.push(message);
        }
        return {
            errorCount: errorCount > 0 ? errorCount : errors.length,
            errorStrings: errors,
            thrown: true
        };
    } finally {
        compiling = false;
        // rulesToMask/collapseRules pushed every CellPattern/Rule onto the
        // global lazy-function worklist, but this gate never plays the game
        // so nothing ever drains it. Clear it on the way out so the shared
        // runtime context doesn't accumulate those objects (and the state
        // graphs they pin) across analyzeSource calls. compile() clears at
        // the start for the same reason; we clear on exit since there is
        // nothing to drain here.
        lazy_function_generation_clear_backlog();
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { psCompileSemantic, psCompileValidateState };
}
