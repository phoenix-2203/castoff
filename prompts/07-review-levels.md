Three small changes, each its own commit. Same commit rules and limits as before: do not touch ~/nightshift/castoff-check, and change nothing in runs/ or notes/.

1. `castoff recheck <run> --notes <file>`: only the notes of that run whose id is in the file, in the order of the run. The file has the same form and the same checks as for `castoff run --notes`. The others count as left out. An id that is not in the run, or that a recheck cannot do again, is left out and named on the screen and in the log.

2. The Reviewer. In the first real run it answered "yes" or "cannot tell" to "Does the project use the package in a way that the probe did not test?" for almost every patch, because a probe is small on purpose. So that answer alone says little. The other three questions did find real problems.
   - A patch is `ready_to_propose` when it applies, changes code, and breaksAnotherFile, supportsOldVersions and stillNeeded are all "no". Anything else there still means `needs_a_person`.
   - usedInAnotherWay stays in the answers and in the report, under "Worth checking". Alone it does not change the result.
   - Results are worked out from the saved facts and answers each time they are read, by this rule. So the reviews that exist count by the new rule without asking the model again, and review.jsonl stays as it is.
   - The report says in one line that a review is made by a model and can be wrong, and that the project's own tests were not run.

3. The mistake you found: the Reviewer's facts must sort versions by number before they say "from ... to ...".

Update SPEC.md. Tests for each, offline. For the second one: a saved review that was `needs_a_person` only because of usedInAnotherWay now counts as ready, and one with a "cannot tell" in another question does not.

Finish when the tests and the type check pass, the gate on main is green and there are 0 open issues. Do not run anything on a real run. Tell me the commit and the number of tests.
