# MIS95 desktop

MIS95, the Win95 mixed-initiative workbench in `src/mis.html`, packaged as a
GUI95 app. It is a redesign of Kevin De Keyser's PuzzleScript+MIS
(<https://dekeyser.ch/puzzlescriptmis/>).
Automatic uses native C++ with optional CUDA on Windows x64. CPU work starts
immediately; generation uses seven CPU producers plus two scorers for GPU
discoveries, with fair admission and supported exact GPU BFS scoring. Missing CUDA retains native CPU execution; missing native helpers
use the bundled WASM worker. JavaScript remains selectable. Other platforms
currently retain WASM. See [backend build/distribution details](backend/README.md).

**Rank by → Different solutions** compares up to 24 unpinned suggestions,
starting with intact structures and higher effort. A background worker
replays the saved inputs under the original rules. Among up to four marked
boards, each solution wins only its own board. Each pair differs on at least
two tiles or 2% of the grid rounded up, whichever is larger.

MIS lowers the rank of a route that reaches the original starting board
before winning or also solves the original. When the original has a verified
solution, MIS checks the reverse direction too. It also looks for long
repeated sequences of changes anywhere along the routes, including shared
endings. A match needs at least four consecutive changes covering at least
75% of the shorter route's changes. Each change records the objects added
and removed at each location after automatic turns settle. Unchanged
turns and unrelated scenery have no effect.

This compares the current saved solutions. A shorter proof can change
the selection, and other solutions may still work on several boards.
Structure and difficulty remain preferences. The eight visible slots
can include unmarked suggestions. Random games skip the comparison.

It runs offline, including its bundled demos.
Per-level generation continues when the window is minimized; it does not keep the computer awake. Generated collections
are checkpointed locally and reopen paused.
The older openFrameworks application in `tools/puzzlescriptmis-app` is separate.

From the repository root, with Node 22.12 or newer and GNU Make:

```
make                 # web build, unpacked desktop app and GUI95 archive
make install         # build, then install for the current user
make serve           # build, then serve the web version (8000 or a free port)
make mis_app_start   # build, then launch the development desktop shell
make mis_web_bundle  # web build only, without Electron dependencies
make mis_app_tests   # native file and preference checks
node desktop/mis/smoke.cjs # packaged host check (after make; needs root npm deps)
make help            # existing engine, solver, hardware and web targets
```

Outputs: `build/mis-web/mis.html`, `release/mis/win-unpacked/mis95.exe`
on Windows, `release/mis/mac-arm64/MIS95.app` on macOS, and
`release/mis/linux-unpacked/mis95` on Linux. Archives go to
`gui95-dist/`. Electron dependencies are isolated in `desktop/mis/node_modules`;
the normal PuzzleScript npm dependencies are unchanged.

`make install` uses the shared GUI95 helper: a stable per-user app folder and
a Start menu, Dock or Linux applications-menu entry. A plain build creates no
launcher or file associations. PuzzleScript's common `.txt` extension is
deliberately not registered as a system default. Use Open, recent files, or pass
a `.txt`, `.ps` or `.puzzlescript` file to the executable. Subsequent file launches
reuse the existing window. The default macOS build is Apple silicon.

Desktop Open and Save use native dialogs and remember the last successful folder
across restarts. Save As uses the current filename. Recent games appear above
Exit in File; numeric keys reopen them while that menu is open. Unsaved changes
offer Save, Discard or Cancel before replacement or exit. Canceled and failed
saves keep the game dirty. Browser Save continues to download a text file.

The renderer has no Node access. Local app assets use a stable private origin,
so worker/wasm loading and recovery storage work without an HTTP server. User
games, recovery and preferences live outside the installed app. Automated checks
must set `MIS95_USER_DATA` to an isolated directory.

The browser and desktop builds share Stephen Lavelle’s `src/images/mis.svg` artwork.
The shared `scripts/gui95-{app,icons}.mjs` helpers are copied unchanged from
`increpare/gui95` (MIT, Stephen Lavelle, 2026). Existing engine, CodeMirror and
asset notices travel with the web resources; see the repository LICENSE and
the source files for their respective terms.
