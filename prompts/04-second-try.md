Read SPEC.md and AGENTS.md again. Same commit rules: one small change per commit, each pushed at once, pull main first.

The real run is still going in ~/nightshift/castoff. Do not touch that folder or stop it. Work in a separate clone, as you did last night.

Why: in the night's run the crew's own probe did not work (exit 2) in 47 of 177 notes. Each probe gets one attempt today.

1. Second try. When a probe exits 2 on either version, the Prover gets one chance to repair it, then the Judge runs it again on both versions from the start.
   - Show the Prover the probe and what both runs printed, as data inside the usual markers. Call them run A and run B in random order. Do not say which version is old or new, and do not say which answer we hope for.
   - The prompt says: fix the setup so the probe can tell. Keep testing the same behaviour. If it cannot be tested this way, say so and change nothing.
   - Exit 1 on the old version and 0 on the current one is still the only way to `healed`. Never retry a probe that gave a clear answer.
   - One repair at most. The log records the first and second exit codes and that a repair was used. The report counts repaired probes separately.
2. New verdict `could_not_tell`: the old version, or the current one, still exits 2 three times. Today that is mixed into `not_reproduced` and `error`, which hides how often our probe was the problem. `not_reproduced` then means only that the old version really behaved well. Do not rewrite old logs.
3. The rate-limit mix-up you found: a failed npm install whose message only names a package such as express-rate-limit must not count as a limit. Also cap the waiting for one note at 90 minutes, then `error`.
4. Update SPEC.md for all of this.

Tests for each, including: a repair that turns exit 2 into a clear answer, a repair that changes nothing, a second exit 2, and a kill -9 between the repair and the second judging.

Wait for a green gate on main with 0 open issues. Then update ~/nightshift/castoff-check to that commit and install there. Do not run anything. Tell me when it is ready.
