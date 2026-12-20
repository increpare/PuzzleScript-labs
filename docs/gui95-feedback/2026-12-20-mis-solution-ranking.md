# GUI95 feedback — MIS95 solution ranking

## Context

MIS95 workbench at 7367fddd on Windows 11. The shared checkout also has unrelated staged firmware work. The GUI95 skill revision is unknown. Checked Chrome 159 at 1360×900 and 1024×768 and the Windows Electron preview at 1360×900 in isolated profiles.

## Handoff summary

The new ranking option uses the existing select control, preserves pins and keeps fallback suggestions available. No unresolved ranking UI issues were observed. macOS, Linux and other browsers were not checked here. The Windows preview uses the existing packaged shell and the distribution's hash-matched native helper sources in an isolated build.

## Finding — Stable cards can acquire a different solution

Source inspection showed that the shortest-path prover can replace the solution of a visible suggestion without changing its grid or card identity. A delayed ranking keyed only by grid could then label the wrong solution. Keep stable controls for focus, but tie each replay result to both the grid and the exact inputs. Defer reordering while the pointer or focus is on a card.

Fixed in the workbench. The browser test replaced a solution while its Watch button held focus. The same button retained focus. On focus exit the invalidated witness dropped out of the selected group. Clearing cards and changing ranks cleared the marks. Live generation in both builds produced sets of four for which only the diagonal of the original-engine replay matrix won.

## Finding — Wait for initial preset analysis before injecting test suggestions

The first Chrome test timed out waiting for marked cards. A diagnostic run returned all four expected indices. Initial preset analysis can replace the active transform and clear its shelf, so observing only the compiled model is an insufficient readiness signal. The exact timing of the failed run was not captured. Waiting for recovery and preset facts before adding controlled candidates passed three consecutive Chrome runs and the desktop check.

## Follow-up — Compare with the original while its solver is running

The second pass uses the Windows checkout at b1a46b6a. The stronger ranking considers up to 24 suggestions. The original board is available before its solver returns. An independent replay audit of Deadly Cat Maze found that 9 of 16 suggestions solved the original while its own search had no answer. The first implementation skipped both directions in that case. The worker now checks the available direction immediately and reevaluates when a proof arrives. A regression covers missing, invalid and subsequently valid proofs.

Cards can show the move where a solution returns to the original board. Alternatives stay accessible and a lower-ranked pick survives checkpoint trimming. The controlled Chrome test exercised a return on move two, a solution shared with the original, two distinct picks, focus, pins, clearing and random rules.

The controlled test passed in Chrome 159 at 1360×900 and 1024×768 and in the isolated Windows Electron preview at 1360×900. The preview used the existing packaged shell and backend with the updated web assets. A live run reported native C++ and CUDA ready, received 82 suggestions and marked three of the 24 checked. Each saved solution won only its own marked board. The packaged smoke check passed. No unresolved UI defect was observed. This pass did not check other operating systems, display scaling or a fresh installer.
