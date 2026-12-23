# Castoff

```js
// TODO: Don't skip once a fix for https://github.com/jsdom/jsdom/issues/3029 is released.
it.skipIf(isJsdom())('should not respond to drag events after becoming disabled', …
```

That note is from MUI. The bug has been fixed, but the test is still skipped.

**Castoff finds notes like this overnight, tests whether the bug is really gone, and writes the patch that takes the workaround out.**

Built solo by [ph0enix](https://github.com/phoenix-2203) for the [Night Shift hackathon](https://www.wemakedevs.org/hackathons/nightshift), with Tirion, Omega and SonarQube Cloud.

| | |
|---|---|
| The report as a web page | [phoenix-2203.github.io/castoff](https://phoenix-2203.github.io/castoff/) |
| The night's log | [`night.jsonl`](runs/2026-12-23T00-46-03.481Z/night.jsonl): 7 h 2 min in one stretch, no restarts, nobody touching it |
| The report it left | [`morning.md`](runs/2026-12-23T00-46-03.481Z/morning.md), and [the same report](runs/2026-12-23T00-46-03.481Z/morning-reviewed.md) with the later reviews added |
| How often it was right | [`AUDIT.md`](AUDIT.md), with every mistake we found |
| SonarQube Cloud | [phoenix-2203_castoff](https://sonarcloud.io/project/overview?id=phoenix-2203_castoff) |

## What happened with that MUI note

Castoff showed that the bug is in jsdom 30.1.3 and gone in 31.0.1, the version MUI uses. It wrote a patch, and then ran MUI's own Slider tests on a GitHub machine ([job](https://github.com/phoenix-2203/castoff/actions/runs/51319189613)):

| | Passed | Skipped | Failed |
|---|---|---|---|
| Without the patch | 192 | 26 | 0 |
| With the patch | 194 | 24 | 0 |

Two forgotten tests run again, and pass.

## One night, then a day of fixing what it got wrong

The crew started at 1:46 AM Lagos time on 23 December 2026 and stopped by itself at 8:48 AM. It worked through 195 notes from 169 public projects.

In the morning we checked its answers, found the weak spots, fixed them, and ran the unclear and "still broken" notes again. The first column is the unattended night. The second is where the same 195 notes stand now.

| Answer | After the night | Now | What it means |
|---|---|---|---|
| Can come off | 33 | 48 | The bug shows on an older version and is gone on the one the project uses |
| Can come off after an update | – | 27 | The project's version has the bug, and a newer one we tested does not |
| Still broken | 60 | 68 | The report was closed, but the bug still shows, also on every newer version that gave an answer. Keep the workaround |
| Not proven | 69 | 27 | Our test did not show the bug on an older version, or did not work |
| Cannot be tested | 24 | 15 | Needs a browser, for example |
| Not a workaround | 9 | 10 | The note only mentions the link |

"Can come off" is about the bug, not about the patch. Of the 48, 44 have a patch. **22 of those are ready for a person to propose:** the Reviewer found nothing against them, and nothing new went wrong when we tried them in their project. 16 of the 22 passed at least one of the project's own checks. The others could not be tried there.

SonarQube refused two of the night's 33 pull requests: [#28](https://github.com/phoenix-2203/castoff/pull/28) for repeated code and [#37](https://github.com/phoenix-2203/castoff/pull/37) for running generated code. They are still open.

**Nothing was sent to the 169 projects.** Every pull request is in this repo, and a person decides what to do with a patch.

## How one note travels

```mermaid
sequenceDiagram
    participant S as Scout
    participant R as Reader
    participant H as Historian
    participant P as Prover
    participant J as Judge
    participant M as Remover
    participant G as Gatekeeper
    participant V as Reviewer
    participant T as Tester
    S->>R: a note that links to a closed bug
    R->>H: a real workaround, and this is the package
    H->>P: older versions, and the one in use
    P->>J: a small test that shows the bug
    J->>J: run it 3 times on each version, up to 8 of them
    J->>M: bug on the old one, gone on the new one
    M->>G: a patch without the workaround
    G->>G: merge here only if SonarQube passes that exact commit
    G->>V: does anything in the whole project speak against it?
    V->>T: run the project's own checks, without and with the patch
```

A closed issue proves nothing. A workaround can come off only when the same test **fails on an older version and passes on the one the project uses**. Plain code decides that, never a model.

## Who is on the crew

| Role | Runs on | Job |
|---|---|---|
| Scout | code | Finds notes with GitHub code search |
| Reader | Omega agent, answers through Tirion | Says whether it is a real workaround, and which package and bug it is about |
| Historian | code | Finds which older versions to try, and the version in use |
| Prover | Tirion, started by Omega | Writes the test, and may repair it once if it could not tell |
| Judge | code | Runs the test and gives the answer |
| Remover | Tirion, started by Omega | Writes the patch |
| Gatekeeper | code | Opens the pull request here, sends SonarQube's issues back to Tirion once, merges only on a pass |
| Reporter | code | Writes the morning report from the log alone |
| Reviewer | Omega agent, answers through Tirion | Reads the whole project and looks for reasons against the patch. Plain code decides from its answers |
| Tester | code, on GitHub | Runs the project's own type check, lint and tests, without and with the patch, on a machine that is thrown away |

**Omega** runs the crew: one workflow per note ([`workflow.ts`](src/workflow.ts)), saved steps ([`state.ts`](src/state.ts)), the Reader agent with its own model provider ([`reader.ts`](src/reader.ts)), the Reviewer agent ([`reviewer.ts`](src/reviewer.ts)), the sandbox and runner that start Tirion ([`tirion.ts`](src/tirion.ts)), and the lock that stops two crews running at once ([`night.ts`](src/night.ts)).

**Tirion** wrote all the product code here, and at night it makes every file change the crew needs.

**SonarQube Cloud** guards `main`. It failed our own first version with four issues. We fixed the code and never marked, skipped or excluded one.

## Run it

You need Node 22.18 or newer, Tirion and the GitHub CLI, both signed in. There are no other keys and no `.env` file.

```sh
git clone https://github.com/phoenix-2203/castoff && cd castoff
npm ci --ignore-scripts
npm test
```

### Pull the plug yourself

This runs three real notes. The first is the MUI one above.

```sh
node src/cli.ts run --rehearsal --notes notes/rehearsal.json
```

Kill it from another terminal at any moment, then run the same command again:

```sh
pkill -9 -f "src/cli.ts run"
```

It goes on from the last saved step and does not repeat finished ones. Our own test: killed while it waited for SonarQube, started again, no second test or pull request was made, and the first one was merged ([log](runs/rehearsal-2026-12-22T23-37-02.282Z/night.jsonl)).

The crew only ever opens pull requests in this repo. If your login may not push here, it says so in the report, keeps the answer and the patch, and goes on.

### The rest

```sh
node src/cli.ts scout            # find notes
node src/cli.ts run              # work through them, 7 hours if not said
node src/cli.ts recheck <run>    # judge its unclear notes again, on more versions
node src/cli.ts review <run>     # look for reasons against its patches
node src/cli.ts try <run>        # try its patches in the real projects, needs push rights here
node src/cli.ts report <run>     # write the report again from the log
node src/cli.ts page <run>...    # the same as a web page, later runs after the first
node src/cli.ts clock <run>      # work out the unattended time from the log
```

## What went wrong, and what we don't claim

- **13 of the night's 33 "can come off" answers had a problem.** Some patches broke another file, some workarounds were still needed for older versions, some tests missed a way the project uses the package. That is why the Reviewer and the Tester exist. They were built after the night. [`AUDIT.md`](AUDIT.md) lists every one.
- **The night picked its old version badly.** It went by the day the bug report was closed, which is often long after the fix. Now the Judge tries more versions.
- **"Passed" is only as good as the checks that ran.** For many projects that was the type check or the lint, not the tests. `tries.jsonl` says what ran.
- **27 notes are still not proven,** mostly because our own test did not work.
- **The 7 hours include about 78 minutes** of opening pull requests and waiting for SonarQube and GitHub. Without them it is 5 h 44 min.
- **An earlier run that night was stopped by hand** after about an hour, to fix how packages are installed. [Its log](runs/2026-12-22T23-47-09.744Z/night.jsonl) is here too.
- **72 notes about packages with native code** were moved to the back of the queue, because our sandbox blocks them. We kept the sandbox.
- **Tests from strangers' bug reports run on your machine.** They get no tokens, no install scripts and can read only their own folder, but they can reach the network.

## Other AI tools

Claude planned the project, wrote the spec and the prompts for Tirion, reviewed the results and drafted this README and the audit. Tirion ran on a Claude model too, so the audit is not an outside review. The prompts are in [`prompts/`](prompts).

Tools such as BlockedTODO already tell you when a linked issue closes. Castoff adds the proof and the patch.

## Licence

[MIT](LICENSE)
