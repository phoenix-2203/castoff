# How often was Castoff right?

Checked on 23 December 2026, after the night of `2026-12-23T00-46-03.481Z`.

**Of the night's 33 "can come off" answers, 20 held up and 13 had a problem.** In most of the 13 the bug really was gone, but the patch would have hurt the project.

That is why the crew now has a Reviewer and a Tester. **None of the 13 is among the patches Castoff now calls ready.**

## How it was checked

- All 33 tests ran again on a second computer (Linux). 32 gave the same result. The other, `beam-web`, could not run there: the sandbox blocked a temporary folder.
- Each test and patch was read against the bug and the project's code.
- 29 patches were tried in their real projects: the project's own type check, lint and tests, without and with the patch. 17 passed, 5 failed and 7 could not be tried.
- 10 of the 60 "still broken" answers, picked at random, ran again too. All 10 gave the same result.

**Limits.** Claude did this check, and Tirion ran on a Claude model too, so it is not an outside review. We found six problems by reading. The Reviewer then pointed us to six more, and the Tester to the last one. There may be others. "Held up" means that no problem was found, not that there is none.

## The 13 with a problem

| Note | What is wrong | How we know |
|---|---|---|
| `rushstack-patch-base-eslint-3458` (microsoft/rushstack) | The bug is still there in ESLint 9.37.0 with the older config format, which this project supports. Our test used the newer format. | Ran ESLint |
| `remotion-patch-eslint-eslint-3458` (remotion-dev/remotion) | Same bug, same gap in our test. | Read |
| `perfcompare-loader-react-router-11864` (mozilla/perfcompare) | Removes a `generation` value that other files still use. | The project's checks failed |
| `coc-tsserver-…-typescript-36367` (neoclide/coc-tsserver) | The removed line protects people on TypeScript older than 3.8.1. | Read |
| `mudita-center-use-app-navigate-react-router-7634` (mudita/mudita-center) | The project uses `HashRouter`. Our test used another kind of router, which may be the only one the fix covers. | Read |
| `openclaude-proxy-axios-4531` (Twigpine/openclaude) | The removed setting also stops axios from using the proxy a second time. | Read |
| `ros-typescript`, 3 notes with typescript-eslint 10632 (foxglove/ros-typescript) | The linter no longer crashes, but the lines now break one of its rules. | Ran the lint: 0 errors before, 11 after |
| `spartacus-index-typescript-9532` (SAP/spartacus) | The note names a second TypeScript bug, 18877, which is still open. | Read the issue |
| `atlaspack-compilerhost-typescript-39547` (atlassian-labs/atlaspack) | Removes `redirectTypes`, which `TSTypesTransformer.ts` still uses. | Searched the project |
| `example-repo-zip0-formatutils-babel-8741` (yarnpkg/example-repo-zip0) | `Configuration.ts` uses the value in a way the new form does not allow. SonarQube had already refused this one. | Read |
| `requirements-js-validationtarget-typescript-eslint-9882` (cowwoc/requirements.js) | Adds a new lint error. | The project's lint failed |

## The 20 where no problem was found

| Note | Project | Package |
|---|---|---|
| `core-test-setup-jsdom-2177` | dotCMS/core | jsdom 26.0.0 → 28.1.0 |
| `deepl-node-client-axios-907` | DeepL/deepl-node | axios 0.19.0 → 1.20.0 |
| `post-feed-reader`, 2 notes with axios 907 | Guichaguri/post-feed-reader | axios 0.19.0 → 1.15.2 |
| `spherov2-js`, 2 notes with typescript 5711 (one patch needs reformatting) | igbopie/spherov2.js | typescript 1.7.3 → 4.2.2 |
| `vscode-css-languages-cssnodes-typescript-12083` | microsoft/vscode-css-languageservice | typescript 2.3.0 → 6.0.3 |
| `whatsplaying-setuptests-jest-dom-427` (the patch only removes a comment) | gloaysa/whatsplaying | @testing-library/jest-dom 5.17.0 → 6.4.2 |
| `mui-slider-jsdom-3029` | mui/material-ui | jsdom 30.1.3 → 31.0.1 |
| `msw-parse-multipart-data-jsdom-2555` | mswjs/msw | jsdom 28.0.0 → 31.0.1 |
| `roblox-ts-transformpaths-typescript-40603` | roblox-ts/roblox-ts | typescript 5.3.3 → 5.9.3 |
| `report-designer-index-typescript-41468` | datahu-cn/report-designer | typescript 4.1.5 → 4.9.5 |
| `jsonschema-editor-re-…-typescript-3496` | Optum/jsonschema-editor-react | typescript 1.6.2 → 3.9.9 |
| `apps-helpers-typescript-44373` (refused by SonarQube) | centrifuge/apps | typescript 5.0.4 → 5.3.3 |
| `t2-storagemanager-typescript-7294` (no patch was written) | Cryptonomic/T2 | typescript 3.2.2 → 4.9.5 |
| `webapp-setuptests-jsdom-2524` | diablo4dad/webapp | jsdom 27.3.0 → 29.1.1 |
| `beam-web-setuptests-jest-15747` | bsc-oss/beam-web | jest 30.2.0 → 30.4.2 |
| `jc-website-jest-config-jest-9771` | JCofman/jc-website | jest-resolve 27.5.1 → 28.1.0 |
| `eslint-config-ghu-jest-resolver-jest-9771` | goransh/eslint-config-ghu | jest-resolve 27.5.1 → 29.6.4 |
| `markdown-pane-acterrorworkaround-react-14853` (no patch was written) | SolidOS/markdown-pane | react-dom 16.8.6 → 17.0.2 |

## Does the Reviewer catch bad patches?

**On the night's 31 patches** it stopped 12 of the 13 bad ones. It missed `requirements-js`, which the Tester stopped. It also held back two that were fine: `roblox-ts` and `whatsplaying`. This is not a fair test, because we built the Reviewer after seeing six of these mistakes and chose its final rule after seeing its answers.

**On 13 new patches** the test was fair. They came from later runs, with the rule already fixed, and we wrote down which ones we thought were bad before looking at its answers.

| | Reviewer said no | Reviewer said ready |
|---|---|---|
| We said bad (5) | 5 | 0 |
| We said fine (8) | 1 | 7 |

The five bad ones: `azure-sdk-for-js`, `xxscreeps` and `genshin` add new type errors, `legend-studio` only changes a comment, and `jest` still runs with older Prettier versions that have the bug. The one it held back without need was `todo-app`. Thirteen is a small number, so read this as a good sign, not a rate. What we wrote down is in [`notes/blind-check.md`](notes/blind-check.md).

## A pass is not proof

The Tester passed patches that we know are bad, for example for `coc-tsserver`, `atlaspack` and `mudita-center`. The checks that could run there did not touch the part that breaks. A patch is only called ready when the Reviewer found nothing **and** the Tester found nothing new.
