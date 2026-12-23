# Recheck of `2026-12-23T07-59-58.390Z`: 42 notes got a verdict (0 errors) and 1 workaround can come off

Run `2026-12-23T13-00-44.656Z`. It ended because: all notes done.

This run does 42 notes of the run `2026-12-23T07-59-58.390Z` again. 8 notes were left out, and nothing about those has changed.

| Verdict | Before | Now | Left out |
|---|---|---|---|
| `healed` | 0 | 1 | 6 |
| `update_first` | 0 | 2 | 0 |
| `still_broken` | 19 | 23 | 0 |
| `not_reproduced` | 1 | 4 | 0 |
| `could_not_tell` | 21 | 12 | 0 |
| `flaky` | 0 | 0 | 0 |
| `not_a_workaround` | 0 | 0 | 1 |
| `not_fixed_upstream` | 0 | 0 | 0 |
| `cannot_test` | 1 | 0 | 0 |
| `error` | 0 | 0 | 1 |

## What is proven

Reviews of the patches: `ready_to_propose` 0, `needs_a_person` 1, `could_not_review` 0.

A review is made by a model and can be wrong. **The project's own tests were not run.**

Tries of the patches in their projects: `passed` 1, `failed` 0, `could_not_try` 0.

### Can come off: `jest-inlinesnapshots-prettier-3150-be7af4`

- `jestjs/jest`, `packages/jest-snapshot/src/InlineSnapshots.ts`, about https://github.com/prettier/prettier/issues/3150
- The bug is in `prettier 1.7.4`, and gone in `prettier 3.10.3`, which the project uses (read from yarn.lock). Three runs each
- Pull request: https://github.com/phoenix-2203/castoff/pull/57, merged, after SonarQube and the GitHub checks passed commit 4a64d61
- Patch: `runs/2026-12-23T13-00-44.656Z/probes/jest-inlinesnapshots-prettier-3150-be7af4/removal.patch`. **The project's own tests were not run.**
- Try in the project: `passed`, on GitHub: https://github.com/phoenix-2203/castoff/actions/runs/51353752197
  - Ran without and with the patch: ESLint on packages/jest-snapshot/src/InlineSnapshots.ts
  - Ran without and with the patch: the type check with packages/jest-snapshot/tsconfig.json
  - Not run: the tests of packages/jest-snapshot, with jest: it did not work: at require (node:internal/modules/helpers:318:16) { code: 'MODULE\_NOT\_FOUND', path: '/home/tester/project/packages/jest-cli/package.json', requestPath: '..' } Node.js v26.13.1
- Review of the patch: `needs_a_person`
  - Would the patch break another file of the project? Cannot tell: The patch removes no names that other files share, but this test file runs the changed code against real prettier-v2, and nothing shown says whether its expected output stays the same when options.parser remains a function. (packages/jest-snapshot/src/\_\_tests\_\_/InlineSnapshots.test.ts:18)
  - Does the project still support versions that have the bug? Yes: The devDependencies only allow fixed versions, but at runtime this code accepts any prettier from 1.5.0 on that it is given, which includes 1.7.4, where the probe found the bug. (packages/jest-snapshot/src/InlineSnapshots.ts:107)
  - Does the code around the workaround still depend on it, or have another reason for it? Yes: This assignment sits inside a parser function, which 3.10.3 rejects, so the code only serves older prettier versions, where it replaces the function in options.parser with the real parser name. (packages/jest-snapshot/src/InlineSnapshots.ts:176)
- Worth checking: Does the project use the package in a way that the probe did not test? Yes: The project passes a function as the parser, and on 3.10.3 the probe's parser function failed with "Couldn't resolve parser", so the probe only passed through a plugin with astFormat, which the changed code does not use. (packages/jest-snapshot/src/InlineSnapshots.ts:163)

What the Remover said about the patch, unchecked:

````text
In `packages/jest-snapshot/src/InlineSnapshots.ts`, I removed the `options.parser = inferredParser;` override in `createFormattingParser`, along with its comment linking to prettier issue 3150. That was the only place it appeared.

No imports or helpers became unused: `inferredParser` still selects which parser to call. This code is synchronous, so no waiting was needed.

I ran no tests, type check or lint, because this folder contains only that one file. A person should check:

- **Older Prettier versions:** this code formats with whatever Prettier `prettierPath` points to, and this path accepts any version from 1.5.0 up to 3.0.0. Users on a version without the fix would lose the workaround. Confirm the fix is in every version you still support, not just the one this project installs.
- **Formatting differences:** `options.parser` now stays a function during the second formatting pass. Any Prettier logic that compares it to a name like `'typescript'` or `'babel'` could behave differently. Run the inline snapshot tests for both TypeScript and Babel files, ideally including a file with embedded code such as CSS or GraphQL templates.
- **`processPrettierAst` in `./utils`:** it receives the same `options` object, and I couldn't see its source here. Confirm it doesn't rely on `options.parser` being a string.
- **`./worker` (Prettier 3 and later):** it isn't in this folder, so I couldn't check whether it has the same workaround.
````

### Still needed

- `umijs/father`, `tests/dev.test.ts`, about https://github.com/facebook/jest/issues/6034. The bug is still in `jest 29.7.0`, which the project uses (read from pnpm-lock.yaml). Versions tried: `27.5.1` has the bug, `29.7.0` has the bug, `30.5.2` could not tell
- `umijs/father`, `tests/config.test.ts`, about https://github.com/facebook/jest/issues/6034. The bug is still in `jest 29.7.0`, which the project uses (read from pnpm-lock.yaml). Versions tried: `27.5.1` has the bug, `29.7.0` has the bug, `30.5.2` could not tell
- `open-telemetry/opentelemetry-js`, `api/test/tree-shaking/tree-shaking.test.ts`, about https://github.com/webpack/webpack/issues/18242. The bug is still in `webpack 5.114.1`, which the project uses (read from api/package.json). Versions tried: `5.91.0` has the bug, `5.114.1` has the bug, `5.114.2` has the bug
- `snyk/kubernetes-monitor`, `test/helpers/exec.ts`, about https://github.com/facebook/jest/issues/9341. The bug is still in `jest 29.7.0`, which the project uses (read from package-lock.json). Versions tried: `27.5.1` has the bug, `29.7.0` has the bug, `30.5.2` could not tell
- `RequestPolicyContinued/requestpolicy`, `src/content/lib/classes/set.ts`, about https://github.com/Microsoft/TypeScript/issues/10853. The bug is still in `typescript 2.9.2`, which the project uses (read from package-lock.json). Versions tried: `2.0.2` has the bug, `2.9.2` has the bug, `3.9.10` has the bug, `4.9.5` has the bug, `5.9.3` has the bug, `6.0.3` has the bug, `7.1.2` could not tell
- `digdir/designsystemet`, `packages/react/src/components/Combobox/utilities.ts`, about https://github.com/facebook/react/issues/10135. The bug is still in `react-dom 19.3.1`, which the project uses (read from packages/react/package.json). Versions tried: `15.6.1` has the bug, `19.3.1` has the bug
- `turkerdev/fastify-type-provider-zod`, `src/zod-to-json.ts`, about https://github.com/colinhacks/zod/issues/4750. The bug is still in `zod 4.4.3`, which the project uses (read from pnpm-lock.yaml). Versions tried: `3.25.71` has the bug, `4.4.3` has the bug, `4.6.7` has the bug
- `Grunet/keyboard-testing-library`, `test/index.test.ts`, about https://github.com/facebook/jest/issues/1224. The bug is still in `jest 26.6.3`, which the project uses (read from package-lock.json). Versions tried: `13.0.0` could not tell, `26.0.0` has the bug, `26.6.3` has the bug, `27.5.1` could not tell, `28.1.3` could not tell, `29.7.0` could not tell, `30.5.2` could not tell
- `lidofinance/reef-knot`, `packages/ui-lido-legacy/src/ui-react/utils/styledWrapper.ts`, about https://github.com/styled-components/styled-components/issues/115. The bug is still in `styled-components 5.3.11`, which the project uses (read from yarn.lock). Versions tried: `1.0.7` could not tell, `1.0.10` could not tell, `5.0.0` has the bug, `5.3.11` has the bug, `6.7.0` has the bug
- `vladzdev/reflexy`, `src/styled/StyledReflexyWebpackPlugin.ts`, about https://github.com/webpack/webpack/issues/13957. The bug is still in `webpack 5.104.1`, which the project uses (read from package.json). Versions tried: `5.97.1` has the bug, `5.104.1` has the bug, `5.114.2` has the bug
- `team-odsi/veda-ui`, `packages/veda-ui/src/utils/use-async-error.ts`, about https://github.com/facebook/react/issues/14981. The bug is still in `react 18.2.0`, which the project uses (read from yarn.lock). Versions tried: `16.8.3` has the bug, `18.2.0` has the bug, `18.3.1` has the bug, `19.3.1` could not tell
- `hpi-sam/fuesim-digital`, `frontend/src/main.ts`, about https://github.com/immerjs/immer/issues/557. The bug is still in `immer 10.2.0`, which the project uses (read from frontend/package-lock.json). Versions tried: `6.0.2` has the bug, `10.2.0` has the bug, `11.2.26` has the bug
- `rauf-21/forum-api`, `src/infrastructures/security/password-hash-bcrypt.test.ts`, about https://github.com/jestjs/jest/issues/11019. The bug is still in `jest 29.7.0`, which the project uses (read from pnpm-lock.yaml). Versions tried: `26.6.3` has the bug, `27.2.4` could not tell, `29.7.0` has the bug, `30.5.2` could not tell
- `ubiq/pyrus`, `jest_config/test-utils.ts`, about https://github.com/facebook/jest/issues/5785. The bug is still in `jest 26.0.1`, which the project uses (read from package.json). Versions tried: `22.4.2` has the bug, `26.0.1` has the bug, `26.6.3` has the bug, `27.5.1` could not tell, `28.1.3` could not tell, `29.7.0` could not tell, `30.5.2` could not tell
- `navikt/pam-stillingsok`, `src/app/_common/googleTranslateWorkaround/googleTranslateWorkaround.ts`, about https://github.com/facebook/react/issues/11538. The bug is still in `react-dom 19.3.1`, which the project uses (read from package.json). Versions tried: `16.4.2` has the bug, `19.3.1` has the bug
- `Lokicoule/react-boilerplate`, `src/utils/lazyImport.ts`, about https://github.com/facebook/react/issues/14603. The bug is still in `react 18.2.0`, which the project uses (read from pnpm-lock.yaml). Versions tried: `16.7.0` could not tell, `18.0.0` has the bug, `18.2.0` has the bug, `18.3.1` has the bug, `19.3.1` could not tell
- `marcalexiei/fastify-type-provider-zod`, `src/zod-to-json.ts`, about https://github.com/colinhacks/zod/issues/4281. The bug is still in `zod 4.4.3`, which the project uses (read from package.json). Versions tried: `3.25.71` has the bug, `4.4.3` has the bug, `4.6.7` has the bug
- `mao-sz/chesslines`, `packages/zodSchemas/src/index.ts`, about https://github.com/colinhacks/zod/issues/4458. The bug is still in `zod 4.3.6`, which the project uses (read from package-lock.json). Versions tried: `3.25.20` has the bug, `4.3.6` has the bug, `4.6.7` has the bug
- `highcharts/highcharts`, `test/ts-node-unit-tests/test-utils.ts`, about https://github.com/jsdom/jsdom/issues/918. The bug is still in `jsdom 21.1.2`, which the project uses (read from package-lock.json). Versions tried: `1.0.3` could not tell, `21.1.2` has the bug, `22.1.0` has the bug, `23.2.0` has the bug, `24.1.3` has the bug, `25.0.1` has the bug, `26.1.0` has the bug, `31.3.0` has the bug. 4 newer versions were not tested, because of the limit
- `lobbystack/lobbystack`, `apps/admin/src/lib/dom-translation-guard.ts`, about https://github.com/facebook/react/issues/11538. The bug is still in `react-dom 19.3.1`, which the project uses (read from apps/admin/package.json). Versions tried: `16.4.2` has the bug, `19.3.1` has the bug
- `livebud/bud`, `package/viewer/svelte/dom_runtime.ts`, about https://github.com/sveltejs/svelte/issues/6584. The bug is still in `svelte 3.47.0`, which the project uses (read from package.json). Versions tried: `3.41.0` has the bug, `3.47.0` has the bug, `3.59.2` has the bug, `4.2.20` has the bug, `5.1.4` could not tell, `5.63.0` could not tell
- `notaphplover/one-game`, `packages/backend/apps/game/backend-game-application/src/games/application/handlers/GameIdPassTurnQueryV1Handler.spec.ts`, about https://github.com/jestjs/jest/issues/14874. The bug is still in `jest 29.7.0`, which the project uses (read from packages/backend/apps/game/backend-game-application/package.json). Versions tried: `29.6.4` has the bug, `29.7.0` has the bug, `30.5.2` could not tell
- `khulnasoft/kubernetes-monitor`, `helpers/exec.ts`, about https://github.com/facebook/jest/issues/9341. The bug is still in `jest 26.6.3`, which the project uses (read from package-lock.json). Versions tried: `25.0.0` could not tell, `26.0.0` has the bug, `26.6.3` has the bug, `27.5.1` has the bug, `28.1.3` has the bug, `29.7.0` has the bug, `30.5.2` could not tell

## What needs you

- Update first: `code-pushup/cli`, `packages/models/src/lib/core-config.ts`, about https://github.com/colinhacks/zod/issues/454. The bug is in `zod 4.2.1`, which the project uses (read from package-lock.json). The first one we tested without the bug is `zod 4.6.7`. Versions tried: `3.3.1` has the bug, `4.2.1` has the bug, `4.6.7` does not have it
- Update first: `bicyclejs/ts-bicycle`, `src/formatResult.ts`, about https://github.com/prettier/prettier/issues/3823. The bug is in `prettier 1.13.7`, which the project uses (read from yarn.lock). The first one we tested without the bug is `prettier 1.19.1`. Versions tried: `1.10.2` has the bug, `1.13.7` has the bug, `1.19.1` does not have it
- `jscottsmith/react-scroll-parallax`, `src/testUtils/createNodeMock.ts`, about https://github.com/facebook/react/issues/7740. The probe did not show the bug in `react-test-renderer 19.0.0`, so it proves nothing. Versions tried: `15.3.1` could not tell, `15.3.2` could not tell, `18.3.1` could not tell, `19.0.0` does not have it, `19.2.6` does not have it
- `traversable/schema`, `packages/zod-test/src/generator.ts`, about https://github.com/colinhacks/zod/issues/4353. The probe did not show the bug in `zod 4.0.0`, so it proves nothing. Versions tried: `3.24.4` could not tell, `3.25.76` does not have it, `4.0.0` does not have it, `4.1.3` does not have it
- `markdownee/markdownee`, `packages/schema/src/canonical-json-schema.ts`, about https://github.com/colinhacks/zod/issues/4134. The probe did not show the bug in `zod 4.0.0`, so it proves nothing. Versions tried: `3.24.2` could not tell, `3.24.4` could not tell, `3.25.76` does not have it, `4.0.0` does not have it, `4.6.7` does not have it
- `markdownee/markdownee`, `packages/schema/src/apify/to-apify-schema.ts`, about https://github.com/colinhacks/zod/issues/4134. The probe did not show the bug in `zod 4.0.0`, so it proves nothing. Versions tried: `3.24.2` could not tell, `3.24.4` could not tell, `3.25.76` does not have it, `4.0.0` does not have it, `4.6.7` does not have it
- Before you use a patch, run the project's own tests. The probes are about the packages, not about the patches

## What went wrong

Nothing.

## What was not tested

No project's own test suite was run, for any note.

### Our probe could not tell

- `UgnisSoftware/design-system-builder`, `src/components/Radio/src/use-radio.ts`, about https://github.com/facebook/react/issues/18591. 16.13.1 exited 2, 2, 2; 16.14.0 exited 2, 2, 2; 17.0.0 exited 2, 2, 2; 17.0.1 exited 2, 2, 2; 17.0.2 (current) exited 2, 2, 2
- `Saeris/tmdb-api`, `src/__TEST__/index.spec.ts`, about https://github.com/facebook/jest/issues/6434. 23.1.0 exited 2, 2, 2; 26.6.3 exited 1, 1, 1; 27.0.0 exited 2, 2, 2; 27.0.5 (current) exited 2, 2, 2
- `capralifecycle/cdk-cloudfront-auth`, `src/handlers/util/axios.ts`, about https://github.com/axios/axios/issues/3219. 0.20.0 exited 2, 2, 2; 0.36.0 exited 2, 2, 2; 1.0.0 exited 2, 2, 2; 1.22.0 (current) exited 2, 2, 2
- `arhoads76/waku`, `packages/waku/src/minimal/client.ts`, about https://github.com/facebook/react/issues/33937. 18.3.1 exited 2, 2, 2; 19.0.0 exited 2, 2, 2; 19.1.0 exited 2, 2, 2; 19.1.1 (current) exited 1, 1, 1; 19.3.1 exited 2, 2, 2
- `amchappell9/vette-tracker`, `src/utils/typeHelpers.ts`, about https://github.com/colinhacks/zod/issues/831. 3.11.6 exited 2, 2, 2; 3.25.76 exited 2, 2, 2; 4.0.0 exited 2, 2, 2; 4.6.7 (current) exited 2, 2, 2
- `auth0/auth0-nuxt`, `packages/auth0-nuxt/vitest.config.ts`, about https://github.com/nuxt/nuxt/pull/34739. 3.21.11 exited 2, 2, 2; 4.0.0 exited 2, 2, 2; 4.4.2 exited 2, 2, 2; 4.7.1 (current) exited 2, 2, 2
- `pradhankukiran/gracemark-quote`, `package/src/core.ts`, about https://github.com/vercel/next.js/issues/76881. 14.2.35 exited 2, 2, 2; 15.0.0 exited 2, 2, 2; 15.2.1 exited 2, 2, 2; 15.2.4 exited 2, 2, 2; 15.2.8 (current) exited 2, 2, 2
- `davidsoft318/Maskbook`, `packages/maskbook/webpack.config.ts`, about https://github.com/webpack/webpack-cli/issues/1955. 3.3.12 exited 2, 2, 2; 4.0.0 exited 2, 2, 2; 4.6.0 exited 2, 2, 2; 4.7.0 (current) exited 2, 2, 2
- `NoelDeMartin/umai`, `src/utils/web-parsing.test.ts`, about https://github.com/facebook/jest/issues/12183. 25.5.4 exited 2, 2, 2; 26.0.0 exited 2, 2, 2; 26.6.2 exited 2, 2, 2; 26.6.3 (current) exited 2, 2, 2; 27.4.5 exited 2, 2, 2
- `NoelDeMartin/umai`, `src/framework/forms/index.test.ts`, about https://github.com/facebook/jest/issues/12183. 25.5.4 exited 2, 2, 2; 26.0.0 exited 2, 2, 2; 26.6.2 exited 2, 2, 2; 26.6.3 (current) exited 2, 2, 2; 27.4.5 exited 2, 2, 2
- `NoelDeMartin/umai`, `src/services/CookbookService.test.ts`, about https://github.com/facebook/jest/issues/12183. 25.5.4 exited 2, 2, 2; 26.0.0 exited 2, 2, 2; 26.6.2 exited 2, 2, 2; 26.6.3 (current) exited 2, 2, 2; 27.4.5 exited 2, 2, 2
- `madkingsag/stilt`, `packages/util/src/index.ts`, about https://github.com/facebook/jest/issues/11434. 26.6.3 exited 2, 2, 2; 27.0.0 exited 2, 2, 2; 27.4.7 (current) exited 2, 2, 2; 30.4.2 exited 2, 2, 2

## The clock

- start: 2026-12-23 13:00:44 UTC
- end: 2026-12-23 14:14:58 UTC
- longest unbroken stretch: 1 h 14 min, with 1 h 14 min of working time
- working time: 1 h 14 min
- waiting time: 0 s
- gaps: 0
- restarts: 0
- FAIL: the most working time in one stretch without a restart or gap is 1 h 14 min, 6 h are needed

## Verdicts

| Verdict | Notes | Of these with a repaired probe |
|---|---|---|
| `healed` | 1 | 0 |
| `update_first` | 2 | 0 |
| `still_broken` | 23 | 0 |
| `not_reproduced` | 4 | 0 |
| `could_not_tell` | 12 | 0 |
| `flaky` | 0 | 0 |
| `not_a_workaround` | 0 | 0 |
| `not_fixed_upstream` | 0 | 0 |
| `cannot_test` | 0 | 0 |
| `error` | 0 | 0 |

