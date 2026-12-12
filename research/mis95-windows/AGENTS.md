# Hardware-specific MIS95 work

Run standalone MIS95 CPU/GPU generation benchmarks only in a local Codex chat on the target Windows PC, or in a chat explicitly connected to that same PC. For the RTX 4080 SUPER study, the target is `DESKTOP-JGRH0EH`. Before running or resuming, verify the OS, hostname, GPU name and driver from the execution shell. Record them with the results. Opening the chat on another device does not change the required execution host.

If the target PC or GPU is unavailable, report the blocker in the originating chat and stop the benchmark work. Use the same Windows checkout to resume from saved receipts when access returns. Do not start a hosted or remote substitute, run portable experiments as a fallback, assign the work to another chat or agent, or create a scheduled continuation. A separate environment or task requires explicit authorization for that specific change.

Keep the benchmark and its results together in the originating Codex chat. For an unattended run, keep one Windows supervisor with durable logs and a defined cutoff. Check the existing process and latest receipt before resuming so two runs cannot compete for the GPU.
