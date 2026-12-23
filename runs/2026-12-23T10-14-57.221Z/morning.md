# Recheck of `2026-12-23T00-46-03.481Z`: 88 notes got a verdict (0 errors) and 8 workarounds can come off

Run `2026-12-23T10-14-57.221Z`. It ended because: all notes done.

This run does 88 notes of the run `2026-12-23T00-46-03.481Z` again. 107 notes were left out, and nothing about those has changed.

| Verdict | Before | Now | Left out |
|---|---|---|---|
| `healed` | 0 | 8 | 33 |
| `update_first` | 0 | 22 | 0 |
| `still_broken` | 60 | 48 | 0 |
| `not_reproduced` | 19 | 9 | 43 |
| `could_not_tell` | 0 | 1 | 0 |
| `flaky` | 0 | 0 | 0 |
| `not_a_workaround` | 0 | 0 | 9 |
| `not_fixed_upstream` | 0 | 0 | 0 |
| `cannot_test` | 9 | 0 | 15 |
| `error` | 0 | 0 | 7 |

## What is proven

Reviews of the patches: `ready_to_propose` 4, `needs_a_person` 4, `could_not_review` 0.

A review is made by a model and can be wrong. The project's own tests were run for 3 of 8 patches.

Tries of the patches in their projects: `passed` 6, `failed` 2, `could_not_try` 0.

### Can come off: `xxscreeps-index-typescript-10530-5fb7f5`

- `laverdet/xxscreeps`, `packages/xxscreeps/schema/index.ts`, about https://github.com/microsoft/TypeScript/issues/10530
- The bug is in `typescript 2.0.0`, and gone in `typescript 6.0.3`, which the project uses (read from pnpm-lock.yaml). Three runs each
- Pull request: https://github.com/phoenix-2203/castoff/pull/48, merged, after SonarQube and the GitHub checks passed commit 7e80770
- Patch: `runs/2026-12-23T10-14-57.221Z/probes/xxscreeps-index-typescript-10530-5fb7f5/removal.patch`. **The project's own tests were not run.**
- Try in the project: `failed`, on GitHub: https://github.com/phoenix-2203/castoff/actions/runs/51335763221
  - the type check with packages/xxscreeps/tsconfig.json: mods/meta/visual/model.ts(6,19): error TS2305: Module '"xxscreeps/schema/index.js"' has no exported member 'assertVariant'.
  - Ran without and with the patch: ESLint on packages/xxscreeps/schema/index.ts
  - Ran without and with the patch: the type check with packages/xxscreeps/tsconfig.json
  - Not run: the script "test" of packages/xxscreeps: it fails before the patch: at ModuleJob.syncLink (node:internal/modules/esm/module\_job:277:33) at ModuleJob.link (node:internal/modules/esm/module\_job:389:17) { code: 'ERR\_MODULE\_NOT\_FOUND', url: 'file:///home/tester/project/packages/xxscreeps/dist/config/mods.js' } Node.js v26.13.1
- Review of the patch: `needs_a_person`
  - Would the patch break another file of the project? Yes: model.ts imports assertVariant from xxscreeps/schema/index.js and calls it at lines 23 and 36, and the patch deletes that export without changing model.ts, so the import and both calls would fail. (packages/xxscreeps/mods/meta/visual/model.ts:6)
  - Does the code around the workaround still depend on it, or have another reason for it? Cannot tell: The case branches still call assertVariant to narrow visual before reading its fields, and nothing shown establishes whether switch (visual\[Variant\]) alone narrows the project's real type on 6.0.3. (packages/xxscreeps/mods/meta/visual/model.ts:23)
- Worth checking: Does the project use the package in a way that the probe did not test? Yes: The project's Variant is an exported const cast to the string literal type '\_$Variant' and imported by model.ts, while the probe only tested an inline string literal key and a unique symbol declared in the same file. (packages/xxscreeps/schema/index.ts:14)

What the Remover said about the patch, unchecked:

````text
I removed the exported `assertVariant` function from `packages/xxscreeps/schema/index.ts`, along with its comment linking to TypeScript issue 10530. That was the only place the note appeared. The function did nothing at runtime; it only narrowed the type. No imports became unused, and I changed nothing else.

**Please check:**
- **Callers in other files:** `assertVariant` was exported, and this folder contains only this one file, so I couldn't see whether anything else uses it. Search the full project for `assertVariant`. Any remaining import will fail to compile until you delete it and its calls. After that, `switch (x[Variant])` should narrow the type by itself.
- **Type check:** I ran no type check or tests. Run `tsc` on the whole project with the updated TypeScript version, especially where code switches on `[Variant]`.
- **`Variant` cast:** I kept `Symbol('schemaVariant') as never as '_$Variant'`, because the note doesn't say it is part of the workaround.

There was no check right after an action in this file, so nothing needed to be made to wait.
````

### Can come off: `legend-studio-cjs-zipkin-typescript-49298-dfc91d`

- `finos/legend-studio`, `packages/legend-extension-tracer-zipkin/src/CJS__Zipkin.cts`, about https://github.com/microsoft/TypeScript/issues/49298
- The bug is in `typescript 4.7.4`, and gone in `typescript 5.8.2`, which the project uses (read from packages/legend-extension-tracer-zipkin/package.json). Three runs each
- Tested together with `@sindresorhus/is 8.1.0` (a helper, not from the project)
- Pull request: https://github.com/phoenix-2203/castoff/pull/50, merged, after SonarQube and the GitHub checks passed commit e473a89
- Patch: `runs/2026-12-23T10-14-57.221Z/probes/legend-studio-cjs-zipkin-typescript-49298-dfc91d/removal.patch`. **The project's own tests were not run.**
- Try in the project: `passed`, on GitHub: https://github.com/phoenix-2203/castoff/actions/runs/51335763439
  - Ran without and with the patch: ESLint on packages/legend-extension-tracer-zipkin/src/CJS\_\_Zipkin.cts
  - Ran without and with the patch: the type check with packages/legend-extension-tracer-zipkin/tsconfig.json
  - Not run: the tests of packages/legend-extension-tracer-zipkin, with jest: it did not work: at ModuleLoader.importSyncForRequire (node:internal/modules/esm/loader:350:47) at loadESMFromCJS (node:internal/modules/cjs/loader:1786:24) at Module.\_compile (node:internal/modules/cjs/loader:1950:5) at Object..js (node:internal/modules/cjs/loader:2108:10) at Module.load (node:internal/modules/cjs/loader:1690:32) at Module.\_load (node:internal/modules/cjs/loader:1480:12)
- Review of the patch: `needs_a_person`
  - The patch changes only comments
  - Does the code around the workaround still depend on it, or have another reason for it? Yes: The CommonJS re-export that the comment explains stays in the file, and the comment also gives a separate reason for its syntax, the --verbatimModuleSyntax flag, so the patch removes the explanation but not the workaround. (packages/legend-extension-tracer-zipkin/src/CJS\_\_Zipkin.cts:28)
- Worth checking: Does the project use the package in a way that the probe did not test? Yes: The project loads zipkin-javascript-opentracing with \`import = require\` in a CommonJS .cts file, and its comment says --verbatimModuleSyntax is on, while the probe only tested an ES default import of a cut-down @sindresorhus/is with module ESNext and without that flag. (packages/legend-extension-tracer-zipkin/src/CJS\_\_Zipkin.cts:32)

What the Remover said about the patch, unchecked:

````text
The workaround is only partly removed. I took out the comment, but the code that does the re-export is still in `packages/legend-extension-tracer-zipkin/src/CJS__Zipkin.cts`.

**Removed:** the whole `@workaround ESM` note, which was the only place in the file that linked to TypeScript issue 49298. The part about `--verbatimModuleSyntax` was in the same comment, so it went too.

**Kept:** `import Zipkin = require('zipkin-javascript-opentracing')` and `export = { Zipkin }`. This file exists only for the workaround, so removing it fully means deleting the file and changing whatever imports it. Those importers aren't in this folder and you asked for no other file to change. Deleting the file or emptying its exports could break the build.

**To finish the removal:**
1. Find the files that import `CJS__Zipkin.cjs`.
2. Change them to import directly, most likely `import Zipkin from 'zipkin-javascript-opentracing'`.
3. Delete `CJS__Zipkin.cts`, and any reference to it in the build or package config.

**To check:**
- **Types:** confirm that the direct default import type-checks under `NodeNext` with your current TypeScript and `zipkin-javascript-opentracing` versions. The problem can come from the package's own typings, so a TypeScript upgrade alone may not fix it.
- **Runtime:** confirm that the direct import gives you the constructor itself, not an object with a `.default` property.

I ran no type-check or tests. This edit only removes a comment, so behaviour doesn't change.
````

### Can come off: `venice-zod-function-utils-zod-1264-77aee4`

- `alkafinance/venice`, `packages/util/zod-function-utils.ts`, about https://github.com/colinhacks/zod/issues/1264
- The bug is in `zod 3.17.3`, and gone in `zod 3.22.4`, which the project uses (read from packages/util/package.json). Three runs each
- Pull request: https://github.com/phoenix-2203/castoff/pull/51, merged, after SonarQube and the GitHub checks passed commit a46de0c
- Patch: `runs/2026-12-23T10-14-57.221Z/probes/venice-zod-function-utils-zod-1264-77aee4/removal.patch`.
- Try in the project: `passed`, on GitHub: https://github.com/phoenix-2203/castoff/actions/runs/51335763344
  - Ran without and with the patch: the tests of packages/util, with jest (before: 266 passed, 0 failed, 0 skipped. With the patch: 266 passed, 0 failed, 0 skipped)
  - Ran without and with the patch: ESLint on packages/util/zod-function-utils.ts
  - Ran without and with the patch: the type check with tsconfig.json
- Review of the patch: `ready_to_propose`

What the Remover said about the patch, unchecked:

````text
I removed the workaround in `packages/util/zod-function-utils.ts`, but nothing has been typechecked or run, because shell access is blocked in this run.

**Removed**
- The hand-built `new z.ZodFunction({ ...z.function()._def, args, returns })`. `zFunction` now calls `z.function(args, returns)` with the same two values.
- The comment linking to issue 1264, which appeared only once.

No imports or helpers became unused, and nothing in the file needed a wait.

**Please check**
- **Extra arguments are still accepted:** I kept the explicit `.rest(z.unknown())`. The file's `_tuple` types and its doc comment ("Without `Arg`, function shall accept any[]") rely on it. If you want `zFunction` to reject extra arguments, that is a separate change to both the types and the runtime code.
- **Run the typecheck:** I left the `// @ts-expect-error` above `def.implement(impl)` in place. `def` now gets its type from `z.function(...)`, so if that error no longer occurs, TypeScript will report the directive as unused and it should be deleted.
- **Zod version:** there is no `package.json` or lockfile in this folder, so I relied on your statement that the installed version has the fix. On an older version, `z.function(args, returns)` would add its own `.rest(z.unknown())`, which has the same effect as the one already here.

The check can't run here. This run's restrictions deny `shell`, and none of the tools I'm allowed to use can run a typecheck or tests. The folder also has no `package.json`, `tsc
````

### Can come off: `coalesce-api-client-axios-2468-22b3be`

- `IntelliTect/Coalesce`, `src/coalesce-vue/src/api-client.ts`, about https://github.com/axios/axios/issues/2468
- The bug is in `axios 0.19.0`, and gone in `axios 1.21.1`, which the project uses (read from pnpm-lock.yaml). Three runs each
- Pull request: https://github.com/phoenix-2203/castoff/pull/52, merged, after SonarQube and the GitHub checks passed commit 859d789
- Patch: `runs/2026-12-23T10-14-57.221Z/probes/coalesce-api-client-axios-2468-22b3be/removal.patch`.
- Try in the project: `passed`, on GitHub: https://github.com/phoenix-2203/castoff/actions/runs/51335763299
  - Ran without and with the patch: the tests of src/coalesce-vue, with vitest (before: 828 passed, 0 failed, 0 skipped. With the patch: 828 passed, 0 failed, 0 skipped)
  - Ran without and with the patch: ESLint on src/coalesce-vue/src/api-client.ts
  - Ran without and with the patch: the type check with src/coalesce-vue/tsconfig.json
- Review of the patch: `ready_to_propose`
- Worth checking: Does the project use the package in a way that the probe did not test? Yes: The project calls \`getUri\` on \`AxiosClient\` and takes the baseURL from \`AxiosClient.defaults.baseURL\`, while the probe only passed \`baseURL\` directly in the request config on the global axios and never tested a baseURL set through defaults. (src/coalesce-vue/src/api-client.ts:2595)

What the Remover said about the patch, unchecked:

````text
I removed the workaround for axios issue 2468 from the `url` getter in `src/coalesce-vue/src/api-client.ts`. That was the only place it appeared.

- **Removed:** the comment linking to the issue, and the code that added `AxiosClient.defaults.baseURL` to the front of the URL when it was missing.
- **Now:** the getter ends with `return AxiosClient.getUri(request);`. It still returns `null` when there is no request.
- **Not needed:** no imports or helpers became unused, and nothing here depends on timing, so no wait was added.

I ran no tests, type check or lint. The folder contains only this one file, so I also couldn't confirm which axios version is installed.

**For a person to check:**
- **Older axios versions:** this file still has an "Axios 0.x" branch in its request interceptor. If the package lets consumers use an axios version without the fix, `url` will be missing the `/api` prefix for them. Check the allowed axios range in `package.json`.
- **Unusual base URLs:** axios now does all the joining of `baseURL` and path. Run the tests that check `.url`, especially with a `baseURL` that ends in a slash, is an absolute URL, or is set per request.
````

### Can come off: `genshin-list-schema-zod-4143-b65044`

- `swelden/genshin-list`, `backend/schema.ts`, about https://github.com/colinhacks/zod/issues/4143
- The bug is in `zod 4.0.0`, and gone in `zod 4.1.13`, which the project uses (read from package-lock.json). Three runs each
- Pull request: https://github.com/phoenix-2203/castoff/pull/53, merged, after SonarQube and the GitHub checks passed commit 5bbae1d
- Patch: `runs/2026-12-23T10-14-57.221Z/probes/genshin-list-schema-zod-4143-b65044/removal.patch`. **The project's own tests were not run.**
- Try in the project: `failed`, on GitHub: https://github.com/phoenix-2203/castoff/actions/runs/51336034587
  - the type check with tsconfig.json: backend/format.ts(192,23): error TS2345: Argument of type 'string' is not assignable to parameter of type 'number'.
  - Ran without and with the patch: the type check with tsconfig.json
  - Not run: the tests: the project has no test script
  - Not run: ESLint on backend/schema.ts: it did not work: From ESLint v9.0.0, the default configuration file is now eslint.config.js. If you are using a .eslintrc.\* file, please follow the migration guide to update your configuration file to the new format: https://eslint.org/docs/latest/use/configure/migration-guide If you still have problems after following the migration guide, please stop by https://eslint.org/chat/help to chat with the team.
- Review of the patch: `needs_a_person`
  - Would the patch break another file of the project? Cannot tell: No other file uses the removed helper name, but the exported StatFunction type and the parsed stats function change: z.custom passed the original function through with raw numeric results, while z.function() returns a wrapper that validates arguments and turns hp, attack, defense and specialized into strings, and the code that calls stats in other files is not shown. (backend/schema.ts:52)
  - Does the code around the workaround still depend on it, or have another reason for it? Cannot tell: Besides avoiding the bug, the workaround keeps the original unwrapped function and its inner type with numeric results, so the output transforms are not applied to callers, and the code shown does not reveal whether anything relies on that. (backend/schema.ts:40)
- Worth checking: Does the project use the package in a way that the probe did not test? Yes: The probe only tested a bare z.function() with no input or output schemas, while the project passes an input tuple and an output object with transforms, so argument validation, transformed results and the inferred type were never tested. (backend/schema.ts:48)

What the Remover said about the patch, unchecked:

````text
I removed the Zod function workaround from `backend/schema.ts`. Nothing has been run or type-checked, because shell access is blocked in this run.

**Removed**
- The `statFunctionSchema` helper, which wrapped the schema in `z.custom()`.
- The comment linking to issue 4143, which appeared only once.

`StatFunctionSchema` is now a plain `z.function({ input, output })`, still used as the `stats` field in `CharacterDBSchema`. No imports became unused, and nothing in this file needed a wait added.

**Please check**
- **Runtime behaviour:** the old `z.custom()` only checked the value and handed back the original function. As I understand the fixed Zod, parsing returns a wrapped function that validates arguments and results on each call. `StatResultSchema`'s transforms would then apply, so `hp`, `attack`, `defense` and `specialized` come back as formatted strings, not raw numbers. Any caller that formats these itself, or parses the result with a similar schema again, could break.
- **Types:** the inferred `StatFunction` return type should change in the same way, with those four fields going from `number` to `string`. A type check should show most affected callers. This folder contains only `schema.ts`, so I couldn't look at them.
- **Zod version:** there is no `package.json` or lockfile here, so I relied on your statement that the installed version has the fix.

No check has covered this change, and I can't run one here. The run's tool restrictions deny `shell`, so my attempted type
````

### Can come off: `financial-app-budgetpage-typescript-20215-4773d1`

- `Sebazzz/financial-app`, `src/App/js/App/Pages/Report/BudgetPage.ts`, about https://github.com/Microsoft/TypeScript/issues/20215
- The bug is in `typescript 2.6.1`, and gone in `typescript 3.6.4`, which the project uses (read from src/App/package.json). Three runs each
- Pull request: https://github.com/phoenix-2203/castoff/pull/54, merged, after SonarQube and the GitHub checks passed commit e832e5e
- Patch: `runs/2026-12-23T10-14-57.221Z/probes/financial-app-budgetpage-typescript-20215-4773d1/removal.patch`. **The project's own tests were not run.**
- Try in the project: `passed`, on GitHub: https://github.com/phoenix-2203/castoff/actions/runs/51336081804
  - Ran without and with the patch: the type check with src/App/tsconfig.json
  - Not run: the script "test" of src/App: it fails before the patch: opensslErrorStack: \[ 'error:03000086:digital envelope routines::initialization error' \], library: 'digital envelope routines', reason: 'unsupported', code: 'ERR\_OSSL\_EVP\_UNSUPPORTED' } Node.js v24.22.3
  - Not run: ESLint: the project has no configuration for ESLint
- Review of the patch: `ready_to_propose`
- Worth checking: Does the project use the package in a way that the probe did not test? Cannot tell: The probe compiles with target ES2015 and its default lib files, and whether \`new Date(Date)\` is accepted depends on the lib declarations loaded, but the project's own target and lib settings are not shown. (probe.mjs:23)

What the Remover said about the patch, unchecked:

````text
I removed the workaround in both places it appeared in `BudgetPage.ts`, `previousDate` and `nextDate`. The two TODO comments linking to the TypeScript issue are gone, and `new Date(this.preselectedDate as any)` is now `new Date(this.preselectedDate!)`.

I used `!` because `preselectedDate` is typed `Date | null`, and `new Date(...)` doesn't accept `null` under strict null checks. It has no effect at runtime, so behaviour is the same. No imports or helpers became unused.

**To check:**
- **Type-check:** I haven't compiled this, as the folder contains only this one file. Please run the project's type-check. `new Date(Date)` also needs a `lib`/`target` setting of ES2015 or later, because the older ES5 typings may only accept `number | string`.
- **Remaining `as any`:** `currentSheetRoute` still has `this.preselectedDate as any`. It has no link to the issue and doesn't call `new Date(...)`, so I left it alone.
````

### Can come off: `financial-app-sheetstatisticspage-typescript-20215-d72df1`

- `Sebazzz/financial-app`, `src/App/js/App/Pages/Archive/SheetStatisticsPage.ts`, about https://github.com/Microsoft/TypeScript/issues/20215
- The bug is in `typescript 2.6.1`, and gone in `typescript 3.6.4`, which the project uses (read from src/App/package.json). Three runs each
- Pull request: https://github.com/phoenix-2203/castoff/pull/55, merged, after SonarQube and the GitHub checks passed commit b26ee6c
- Patch: `runs/2026-12-23T10-14-57.221Z/probes/financial-app-sheetstatisticspage-typescript-20215-d72df1/removal.patch`. **The project's own tests were not run.**
- Try in the project: `passed`, on GitHub: https://github.com/phoenix-2203/castoff/actions/runs/51336186076
  - Ran without and with the patch: the type check with src/App/tsconfig.json
  - Not run: the script "test" of src/App: it fails before the patch: opensslErrorStack: \[ 'error:03000086:digital envelope routines::initialization error' \], library: 'digital envelope routines', reason: 'unsupported', code: 'ERR\_OSSL\_EVP\_UNSUPPORTED' } Node.js v24.22.3
  - Not run: ESLint: the project has no configuration for ESLint
- Review of the patch: `ready_to_propose`
- Worth checking: Does the project use the package in a way that the probe did not test? Cannot tell: The probe type-checks only with target ES2015 and its default libs, while the project's tsconfig is not shown, so it is open whether the project compiles with a lib that accepts a \`Date\` argument to \`new Date()\`. (probe.mjs:22)

What the Remover said about the patch, unchecked:

````text
I removed the workaround in both places it appeared in `src/App/js/App/Pages/Archive/SheetStatisticsPage.ts`, the `previousDate` and `nextDate` computeds:

- **Comments:** both TODO comments linking to TypeScript issue 20215 are gone.
- **Casts:** `new Date(this.date() as any)` is now `new Date(this.date()!)`.

I used `!` instead of a bare `this.date()` because the observable is created without an initial value, so its type may include `undefined`. The fix for `Date | string` doesn't cover that case. `currentSheetRoute` in the same file already uses `this.date()!`. The `!` has no effect at runtime, so behaviour is unchanged.

No imports or helpers became unused, and nothing here needed to wait for a result.

**To check:** I haven't type-checked this, because the folder has no TypeScript config or dependencies. Please run the project's type check with the TypeScript version it uses now.
````

### Can come off: `todo-app-setuptests-msw-1625-c67a44`

- `jansabbe/todo-app`, `frontend/src/setupTests.ts`, about https://github.com/mswjs/msw/issues/1625
- The bug is in `msw 1.3.5`, and gone in `msw 2.0.1`, which the project uses (read from frontend/package.json). Three runs each
- Pull request: https://github.com/phoenix-2203/castoff/pull/56, merged, after SonarQube and the GitHub checks passed commit 7dbc175
- Patch: `runs/2026-12-23T10-14-57.221Z/probes/todo-app-setuptests-msw-1625-c67a44/removal.patch`.
- Try in the project: `passed`, on GitHub: https://github.com/phoenix-2203/castoff/actions/runs/51336237184
  - Ran without and with the patch: the tests of frontend, with vitest (before: 5 passed, 0 failed, 0 skipped. With the patch: 5 passed, 0 failed, 0 skipped)
  - Ran without and with the patch: ESLint on frontend/src/setupTests.ts
  - Ran without and with the patch: the type check with frontend/tsconfig.json
- Review of the patch: `needs_a_person`
  - Does the code around the workaround still depend on it, or have another reason for it? Cannot tell: The comment says the workaround was written for native fetch with msw 2.0, the same release line the probe calls fixed, so the project may have hit the problem in a request form or with installed transitive dependencies that the probe did not cover, and neither is shown. (frontend/src/setupTests.ts:6)
- Worth checking: Does the project use the package in a way that the probe did not test? Cannot tell: The project uses setupServer and http as the probe does, but neither its handler URLs nor the way its API code sends requests is shown, and the probe tested only an absolute handler URL with a relative string passed to fetch, not relative handler URLs or a Request object. (frontend/src/test-lib/test-server.ts:2)

What the Remover said about the patch, unchecked:

````text
I removed the msw #1625 workaround from `frontend/src/setupTests.ts`:
- the comment linking to the issue, which appeared only once
- the `setGlobalOrigin(window.location.href)` call in `beforeAll`
- the `undici` import, which nothing else in the file used

`beforeAll` now only calls `mswServer.listen({ onUnhandledRequest: "error" })`. This file has no skipped tests and no result checks that needed a wait.

I ran no tests, type check or other checks, because shell access is blocked in this run.

**To check:**
- **Test run:** run the frontend tests. Any "Failed to parse URL" error on a relative URL would mean the installed `msw` doesn't have the fix, or that no global `location` is defined in the test environment.
- **`undici` dependency:** if `undici` is listed in `package.json` only for this workaround, it can probably be removed. `package.json` isn't in this folder, so I couldn't check.
````

### Still needed

- `microsoft/rushstack`, `heft-plugins/heft-typescript-plugin/src/TypeScriptBuilder.ts`, about https://github.com/microsoft/TypeScript/issues/40058. The bug is still in `typescript 5.9.3`, which the project uses (read from the range ~5.9.3 in heft-plugins/heft-typescript-plugin/package.json). Versions tried: `3.9.7` has the bug, `5.9.3` has the bug, `6.0.3` has the bug, `7.1.2` could not tell
- `haystackeditor/haystack-editor`, `extensions/typescript-language-features/src/languageFeatures/completions.ts`, about https://github.com/microsoft/TypeScript/issues/12677. The bug is still in `typescript 5.4.5`, which the project uses (read from extensions/package.json). Versions tried: `2.5.3` has the bug, `5.4.5` has the bug, `5.9.3` has the bug, `6.0.3` has the bug, `7.1.2` could not tell
- `angular/angular-cli`, `packages/angular_devkit/build_angular/src/builders/server/platform-server-exports-loader.ts`, about https://github.com/webpack/webpack/issues/15936. The bug is still in `webpack 5.113.0`, which the project uses (read from packages/angular\_devkit/build\_angular/package.json). Versions tried: `5.111.1` has the bug, `5.113.0` has the bug, `5.114.2` has the bug
- `microsoft/rushstack`, `eslint/eslint-patch/src/modern-module-resolution.ts`, about https://github.com/eslint/eslint/issues/3458. The bug is still in `eslint 9.37.0`, which the project uses (read from the range ~9.37.0 in eslint/eslint-patch/package.json). Versions tried: `8.23.0` has the bug, `9.37.0` has the bug, `9.39.5` has the bug, `10.17.0` could not tell
- `refly-ai/refly`, `apps/web/src/utils/dom-patch.ts`, about https://github.com/facebook/react/issues/11538. The bug is still in `react-dom 18.3.1`, which the project uses (read from pnpm-lock.yaml). Versions tried: `16.4.2` has the bug, `18.3.1` has the bug, `19.3.1` could not tell
- `api3dao/airnode`, `packages/airnode-node/test/helpers/import.ts`, about https://github.com/facebook/jest/issues/6914. The bug is still in `jest 29.7.0`, which the project uses (read from yarn.lock). Versions tried: `23.5.0` could not tell, `27.5.1` could not tell, `29.0.0` has the bug, `29.7.0` has the bug, `30.5.2` could not tell, each together with `@babel/preset-env 8.1.5` (a helper, not from the project)
- `api3dao/airnode`, `packages/airnode-node/test/setup/init/set-define-property.ts`, about https://github.com/facebook/jest/issues/6914. The bug is still in `jest-mock 29.7.0`, which the project uses (read from yarn.lock (the only version there, no package.json asks for it)). Versions tried: `27.5.1` has the bug, `29.7.0` has the bug, `30.5.2` has the bug
- `ArnaudBarre/tsl`, `src/rules/noUnnecessaryCondition/noUnnecessaryCondition.ts`, about https://github.com/microsoft/TypeScript/issues/37160. The bug is still in `typescript 6.0.2`, which the project uses (read from bun.lock). Versions tried: `3.8.3` has the bug, `6.0.2` has the bug, `6.0.3` has the bug, `7.1.2` could not tell
- `ArnaudBarre/tsl`, `src/rules/noUnnecessaryCondition/noUnnecessaryCondition.test.ts`, about https://github.com/microsoft/TypeScript/issues/37160. The bug is still in `typescript 6.0.2`, which the project uses (read from bun.lock). Versions tried: `3.8.3` has the bug, `6.0.2` has the bug, `6.0.3` has the bug, `7.1.2` could not tell
- `Maarten88/rrod`, `src/Webapp/ClientApp/lib/signalr/Errors.ts`, about https://github.com/Microsoft/TypeScript/issues/13965. The bug is still in `typescript 2.8.3`, which the project uses (read from src/Webapp/package.json). Versions tried: `2.2.0` has the bug, `2.8.3` has the bug, `2.9.2` has the bug, `3.9.10` has the bug, `4.9.5` has the bug, `5.9.3` has the bug, `6.0.3` has the bug, `7.1.2` could not tell
- `woldann/exoproc`, `packages/utils/src/errors.ts`, about https://github.com/microsoft/TypeScript/issues/13965. The bug is still in `typescript 5.8.2`, which the project uses (read from package.json). Versions tried: `2.2.0` has the bug, `5.8.2` has the bug, `5.9.3` has the bug, `6.0.3` has the bug, `7.1.2` could not tell
- `onflow/fcl-js`, `packages/sdk/src/sdk.ts`, about https://github.com/babel/babel/issues/8361. The bug is still in `@babel/preset-typescript 7.25.7`, which the project uses (read from package-lock.json). Versions tried: `7.8.3` has the bug, `7.25.7` has the bug, `7.29.17` has the bug, `8.1.8` could not tell
- `equinor/design-system`, `packages/eds-utils/src/utils/setReactInputValue.ts`, about https://github.com/facebook/react/issues/10135. The bug is still in `react-dom 19.3.1`, which the project uses (read from pnpm-lock.yaml). Versions tried: `15.6.1` has the bug, `19.3.1` has the bug, each together with `jsdom 29.1.1` (a helper, not from the project). This is after one repair of the probe. At first old exited 2, 2, 2, current exited 1, 1, 1
- `smashtestio/smashtest`, `src/packages/js/browserinstance.ts`, about https://github.com/sinonjs/sinon/issues/2082. The bug is still in `sinon 14.0.2`, which the project uses (read from the range ^14.0.0 in package.json). Versions tried: `7.4.2` has the bug, `14.0.2` has the bug, `15.2.0` has the bug, `16.1.3` has the bug, `17.0.2` has the bug, `18.0.1` has the bug, `19.0.5` has the bug, `20.0.0` could not tell
- `oaknational/Oak-Web-Application`, `src/utils/generics.ts`, about https://github.com/microsoft/TypeScript/issues/31501. The bug is still in `typescript 5.9.3`, which the project uses (read from pnpm-lock.yaml). Versions tried: `3.5.2` has the bug, `5.9.3` has the bug, `6.0.3` has the bug, `7.1.2` could not tell
- `MetaMask/accounts`, `packages/keyring-utils/src/typing.ts`, about https://github.com/microsoft/TypeScript/issues/31501. The bug is still in `typescript 5.8.3`, which the project uses (read from yarn.lock). Versions tried: `3.5.2` has the bug, `5.8.3` has the bug, `5.9.3` has the bug, `6.0.3` has the bug, `7.1.2` could not tell
- `dhiway/cord.js`, `packages/types/src/DidDocument.ts`, about https://github.com/microsoft/TypeScript/issues/26255. The bug is still in `typescript 5.8.3`, which the project uses (read from yarn.lock). Versions tried: `3.0.1` has the bug, `5.8.3` has the bug, `5.9.3` has the bug, `6.0.3` has the bug, `7.1.2` could not tell
- `KILTprotocol/sdk-js`, `packages/did/src/DidDetails/DidDetails.ts`, about https://github.com/microsoft/TypeScript/issues/26255. The bug is still in `typescript 4.8.3`, which the project uses (read from yarn.lock). Versions tried: `3.0.1` has the bug, `4.8.3` has the bug, `4.9.5` has the bug, `5.9.3` has the bug, `6.0.3` has the bug, `7.1.2` could not tell
- `Sebazzz/financial-app`, `src/App/js/AppFramework/Forms/ValidationMessage.ts`, about https://github.com/Microsoft/TypeScript/issues/21517. The bug is still in `typescript 3.6.4`, which the project uses (read from src/App/package.json). Versions tried: `2.7.2` has the bug, `3.6.4` has the bug, `3.9.10` has the bug, `4.9.5` has the bug, `5.9.3` has the bug, `6.0.3` has the bug, `7.1.2` could not tell
- `trackit/aws-cognito-boilerplate`, `src/shared/utils.ts`, about https://github.com/webpack/webpack/issues/6680. The bug is still in `webpack 4.42.1`, which the project uses (read from yarn.lock). Versions tried: `4.1.0` has the bug, `4.42.1` has the bug, `4.47.0` has the bug, `5.114.2` has the bug
- `Common-Ground-DAO/commonground`, `srv/util/axios.ts`, about https://github.com/axios/axios/issues/5929. The bug is still in `axios 1.20.0`, which the project uses (read from srv/yarn.lock). Versions tried: `1.6.2` has the bug, `1.20.0` has the bug, `1.23.0` has the bug
- `EightfoldAI/octuple`, `src/components/Grid/Grid.types.ts`, about https://github.com/facebook/react/issues/17883. The bug is still in `react-dom 17.0.2`, which the project uses (read from package.json). Versions tried: `16.13.1` has the bug, `17.0.2` has the bug, `18.3.1` could not tell, `19.3.1` could not tell
- `callstack/ai-cli`, `src/commands/chat/cli-options.ts`, about https://github.com/yargs/yargs/issues/1116. The bug is still in `yargs 17.7.2`, which the project uses (read from yarn.lock). Versions tried: `11.1.0` has the bug, `17.7.2` has the bug, `17.7.3` has the bug, `18.2.1` has the bug
- `erickeller/lxdhub`, `packages/api/src/app.controller.spec.ts`, about https://github.com/facebook/jest/issues/1377. The bug is still in `jest 24.8.0`, which the project uses (read from packages/api/package.json). Versions tried: `19.0.2` has the bug, `24.8.0` has the bug, `24.9.0` has the bug, `25.5.4` could not tell, `26.6.3` could not tell, `27.5.1` could not tell, `28.1.3` could not tell, `29.7.0` could not tell
- `erickeller/lxdhub`, `packages/api/src/image/image.service.spec.ts`, about https://github.com/facebook/jest/issues/1377. The bug is still in `jest 24.8.0`, which the project uses (read from packages/api/package.json). Versions tried: `19.0.2` has the bug, `24.8.0` has the bug, `24.9.0` has the bug, `25.5.4` has the bug, `26.6.3` has the bug, `27.5.1` has the bug, `28.1.3` has the bug, `29.7.0` has the bug
- `ajmokotoff/SSTx-Helloworld`, `typescript/ec2-instance-connect-endpoint/.projenrc.ts`, about https://github.com/typescript-eslint/typescript-eslint/issues/251. The bug is still in `@typescript-eslint/parser 5.62.0`, which the project uses (read from the range ^5 in typescript/ec2-instance-connect-endpoint/package.json). Versions tried: `2.12.0` has the bug, `5.62.0` has the bug, `6.21.0` has the bug, `7.18.0` has the bug, `8.77.0` could not tell
- `virajp/linter`, `src/plugins/typescript/rules/no-unnecessary-condition.ts`, about https://github.com/microsoft/TypeScript/issues/37160. The bug is still in `typescript 6.0.3`, which the project uses (read from package.json). Versions tried: `3.8.3` has the bug, `6.0.3` has the bug, `7.1.2` could not tell
- `JetBrains/teamcity-ui`, `src/utils/object.ts`, about https://github.com/Microsoft/TypeScript/issues/12870. The bug is still in `typescript 6.0.3`, which the project uses (read from package-lock.json). Versions tried: `2.1.4` has the bug, `6.0.3` has the bug, `7.1.2` could not tell
- `lovrozagar/solidports`, `packages/recharts/src/index.ts`, about https://github.com/babel/babel/issues/11464. The bug is still in `@babel/preset-typescript 7.29.7`, which the project uses (read from packages/recharts/package.json). Versions tried: `7.9.0` has the bug, `7.29.7` has the bug, `7.29.17` has the bug, `8.1.8` has the bug
- `elumeo/jfs-core`, `src/API/HTTP/HttpClient.ts`, about https://github.com/axios/axios/issues/736. The bug is still in `axios 1.13.1`, which the project uses (read from package.json). Versions tried: `0.16.0` has the bug, `1.13.1` has the bug, `1.23.0` has the bug
- `paolotiu/paymongo`, `packages/core/src/Paymongo/Paymongo.ts`, about https://github.com/axios/axios/issues/1180. The bug is still in `axios 0.21.4`, which the project uses (read from yarn.lock). Versions tried: `0.19.2` has the bug, `0.21.4` has the bug, `0.36.0` has the bug, `1.23.0` has the bug
- `Thilas/plex-betaseries-webhook`, `src/betaseries/betaseries.ts`, about https://github.com/axios/axios/issues/5311. The bug is still in `axios 1.22.0`, which the project uses (read from package.json). Versions tried: `1.11.0` has the bug, `1.22.0` has the bug, `1.23.0` has the bug
- `ministryofjustice/hmpps-allocate-key-workers-ui`, `server/middleware/validationMiddleware.ts`, about https://github.com/colinhacks/zod/issues/479. The bug is still in `zod 4.6.7`, which the project uses (read from package-lock.json). Versions tried: `3.13.4` has the bug, `4.6.7` has the bug
- `raulfdm/layerfig`, `packages/config/src/types.ts`, about https://github.com/colinhacks/zod/issues/5069. The bug is still in `zod 4.4.3`, which the project uses (read from bun.lock). Versions tried: `4.0.17` has the bug, `4.4.3` has the bug, `4.6.7` has the bug
- `steven-mt/fgo-item-planner`, `app/_utils/zod.ts`, about https://github.com/colinhacks/zod/issues/1118. The bug is still in `zod 3.22.4`, which the project uses (read from pnpm-lock.yaml). Versions tried: `3.18.0` has the bug, `3.22.4` has the bug, `3.25.76` has the bug, `4.6.7` has the bug
- `activeviam/atoti-ui-migration`, `src/_addErrorToReport.ts`, about https://github.com/lodash/lodash/issues/3414. The bug is still in `lodash 4.17.21`, which the project uses (read from yarn.lock). Versions tried: `4.17.4` has the bug, `4.17.21` has the bug, `4.18.1` has the bug
- `activeviam/atoti-ui-migration`, `src/_addCorruptFileErrorToReport.ts`, about https://github.com/lodash/lodash/issues/3414. The bug is still in `lodash 4.17.21`, which the project uses (read from yarn.lock). Versions tried: `4.17.4` has the bug, `4.17.21` has the bug, `4.18.1` has the bug
- `fizzstudio/ParaCharts`, `ai.vite.config.ts`, about https://github.com/immerjs/immer/issues/557. The bug is still in `immer 10.2.0`, which the project uses (read from package-lock.json). Versions tried: `6.0.2` has the bug, `10.2.0` has the bug, `11.2.26` has the bug
- `prodioslabs/next-cms`, `packages/auth/src/index.ts`, about https://github.com/nextauthjs/next-auth/issues/572. The bug is still in `next-auth 4.22.1`, which the project uses (read from pnpm-lock.yaml). Versions tried: `3.1.0` has the bug, `4.22.1` has the bug, `4.24.15` has the bug
- `catamphetamine/anychan`, `src/pages/Thread/useAutoUpdate.ts`, about https://github.com/facebook/react/issues/20555. The bug is still in `react 18.3.1`, which the project uses (read from yarn.lock). Versions tried: `17.0.1` could not tell, `18.0.0` has the bug, `18.3.1` has the bug, `19.3.1` could not tell, each together with `jsdom 29.1.1` (a helper, not from the project)
- `undergroundwires/privacy.sexy`, `tests/shared/bootstrap/BlobPolyfill.ts`, about https://github.com/jsdom/jsdom/issues/2555. The bug is still in `jsdom 26.0.0`, which the project uses (read from package-lock.json). Versions tried: `26.0.0` has the bug, `26.1.0` has the bug, `27.4.0` has the bug, `28.0.0` has the bug, `28.1.0` could not tell, `29.1.1` could not tell, `30.1.3` could not tell, `31.3.0` could not tell
- `apollographql/apollo-utils`, `jest.config.base.ts`, about https://github.com/jestjs/jest/issues/14305. The bug is still in `jest-snapshot 29.7.0`, which the project uses (read from package-lock.json (the only version there, no package.json asks for it)). Versions tried: `29.6.1` has the bug, `29.7.0` has the bug, `30.5.2` could not tell
- `no23reason/jest-trx-results-processor`, `src/trx-generator.ts`, about https://github.com/facebook/jest/issues/6924. The bug is still in `jest 26.6.3`, which the project uses (read from yarn.lock). Versions tried: `23.5.0` has the bug, `26.6.3` has the bug, `27.5.1` has the bug, `28.1.3` could not tell, `29.7.0` could not tell, `30.5.2` could not tell
- `tc39/ecmarkdown`, `src/node-types.ts`, about https://github.com/microsoft/TypeScript/issues/39556. The bug is still in `typescript 3.8.3`, which the project uses (read from package-lock.json). Versions tried: `3.8.2` has the bug, `3.8.3` has the bug, `3.9.6` has the bug, `3.9.10` has the bug, `4.9.5` has the bug, `5.9.3` has the bug, `6.0.3` has the bug, `7.1.2` could not tell
- `agriculturegovau/agds-next`, `packages/react/src/core/utils/useId/useId.ts`, about https://github.com/webpack/webpack/issues/14814. The bug is still in `webpack 5.97.1`, which the project uses (read from yarn.lock). Versions tried: `5.64.3` has the bug, `5.97.1` has the bug, `5.104.1` has the bug, `5.114.2` has the bug
- `SirPepe/ornament`, `src/decorators.ts`, about https://github.com/babel/babel/issues/16373. The bug is still in `@babel/plugin-proposal-decorators 7.28.6`, which the project uses (read from package-lock.json). Versions tried: `7.24.1` has the bug, `7.28.6` has the bug, `7.29.17` has the bug, `8.0.2` has the bug, `8.1.7` has the bug
- `walvekarnikhil/amplify-s3-chunk-upload`, `src/axios-http-handler.ts`, about https://github.com/axios/axios/issues/1535. The bug is still in `axios 0.21.1`, which the project uses (read from package.json). Versions tried: `0.18.0` has the bug, `0.21.1` has the bug, `0.23.0` has the bug, `0.36.0` has the bug, `1.23.0` has the bug, each together with `jsdom 29.1.1` (a helper, not from the project)
- `tz1and/tezland-react-app`, `src/setupTests.ts`, about https://github.com/jsdom/jsdom/issues/2555. The bug is still in `jsdom 21.1.0`, which the project uses (read from yarn.lock). Versions tried: `21.1.0` has the bug, `21.1.2` has the bug, `22.1.0` has the bug, `23.2.0` has the bug, `24.1.3` has the bug, `25.0.1` has the bug, `26.1.0` has the bug, `28.0.0` has the bug

## What needs you

- Update first: `linkedin-developers/linkedin-api-js-client`, `lib/restli-client.ts`, about https://github.com/microsoft/TypeScript/issues/36390. The bug is in `typescript 4.9.4`, which the project uses (read from package-lock.json). The first one we tested without the bug is `typescript 5.9.3`. Versions tried: `4.1.3` has the bug, `4.9.4` has the bug, `4.9.5` has the bug, `5.9.3` does not have it
- Update first: `pcattori/vite-env-only`, `src/macro/transform.ts`, about https://github.com/babel/babel/issues/11889. The bug is in `@babel/traverse 7.23.7`, which the project uses (read from pnpm-lock.yaml). The first one we tested without the bug is `@babel/traverse 7.29.20`. Versions tried: `7.10.5` has the bug, `7.23.7` has the bug, `7.29.20` does not have it
- Update first: `unsplash/uploader-prototype`, `src/helpers/object.ts`, about https://github.com/Microsoft/TypeScript/issues/14409. The bug is in `typescript 3.0.3`, which the project uses (read from yarn.lock). The first one we tested without the bug is `typescript 3.9.10`. Versions tried: `2.3.0` has the bug, `3.0.3` has the bug, `3.9.10` does not have it
- Update first: `PhyExDB/PhyExDB`, `shared/types/User.type.ts`, about https://github.com/colinhacks/zod/issues/479. The bug is in `zod 3.24.2`, which the project uses (read from package-lock.json). The first one we tested without the bug is `zod 4.6.7`. Versions tried: `3.13.4` has the bug, `3.24.2` has the bug, `3.25.76` has the bug, `4.6.7` does not have it
- Update first: `kisaragi-hiu/elpas`, `data/schema.ts`, about https://github.com/colinhacks/zod/issues/149. The bug is in `zod 3.24.2`, which the project uses (read from data/bun.lock). The first one we tested without the bug is `zod 4.6.7`. Versions tried: `3.13.4` has the bug, `3.24.2` has the bug, `3.25.76` has the bug, `4.6.7` does not have it
- Update first: `Dust-Mail/desktop`, `src/utils/hooks/useFetchClient.ts`, about https://github.com/colinhacks/zod/issues/493. The bug is in `zod 3.22.4`, which the project uses (read from package-lock.json). The first one we tested without the bug is `zod 4.6.7`. Versions tried: `3.14.3` has the bug, `3.22.4` has the bug, `3.25.76` has the bug, `4.6.7` does not have it
- Update first: `marketen08/nextnetlogintest`, `src/lib/utils.ts`, about https://github.com/colinhacks/zod/issues/454. The bug is in `zod 4.1.8`, which the project uses (read from package-lock.json). The first one we tested without the bug is `zod 4.6.7`. Versions tried: `3.3.1` has the bug, `4.1.8` has the bug, `4.6.7` does not have it
- Update first: `lil-lab/recnet`, `libs/recnet-api-model/src/lib/api/invite-code.ts`, about https://github.com/colinhacks/zod/issues/1630. The bug is in `zod 3.25.76`, which the project uses (read from the range ^3.22.4 in libs/recnet-api-model/package.json). The first one we tested without the bug is `zod 4.6.7`. Versions tried: `3.25.50` has the bug, `3.25.76` has the bug, `4.6.7` does not have it
- Update first: `chakra-ui/chakra-ui`, `vitest.setup.ts`, about https://github.com/jsdom/jsdom/issues/2524. The bug is in `jsdom 26.1.0`, which the project uses (read from package.json). The first one we tested without the bug is `jsdom 27.4.0`. Versions tried: `13.2.0` has the bug, `26.1.0` has the bug, `27.3.0` has the bug, `27.4.0` does not have it
- Update first: `pulumi/pulumi`, `sdk/nodejs/cmd/run/run.ts`, about https://github.com/microsoft/TypeScript/issues/43329. The bug is in `typescript 3.8.3`, which the project uses (read from sdk/nodejs/package.json). The first one we tested without the bug is `typescript 4.9.5`. Versions tried: `3.8.2` has the bug, `3.8.3` has the bug, `3.9.10` has the bug, `4.4.3` has the bug, `4.9.5` does not have it
- Update first: `merceyz/babel-plugin-optimize-clsx`, `src/utils/strings.ts`, about https://github.com/babel/babel/issues/9242. The bug is in `@babel/types 7.6.1`, which the project uses (read from yarn.lock). The first one we tested without the bug is `@babel/types 7.29.20`. Versions tried: `7.2.2` has the bug, `7.6.1` has the bug, `7.18.9` has the bug, `7.29.20` does not have it
- Update first: `linkedin-developers/linkedin-api-js-client`, `examples/retry-and-interceptors.ts`, about https://github.com/axios/axios/issues/5089. The bug is in `axios 1.1.3`, which the project uses (read from package-lock.json). The first one we tested without the bug is `axios 1.11.0`. Versions tried: `1.1.2` has the bug, `1.1.3` has the bug, `1.11.0` does not have it
- Update first: `descope/descope-js`, `packages/sdks/vue-sdk/src/sdk.ts`, about https://github.com/microsoft/TypeScript/issues/42873. The bug is in `typescript 5.4.5`, which the project uses (read from pnpm-lock.yaml). The first one we tested without the bug is `typescript 5.9.3`. Versions tried: `4.1.5` has the bug, `5.4.5` has the bug, `5.9.3` does not have it
- Update first: `RADAR-base/ManagementPortal`, `src/main/webapp/app/core/util/operators.ts`, about https://github.com/microsoft/TypeScript/issues/16069. The bug is in `typescript 4.3.5`, which the project uses (read from yarn.lock). The first one we tested without the bug is `typescript 5.9.3`. Versions tried: `2.3.3` could not tell, `4.0.2` has the bug, `4.3.5` has the bug, `4.9.5` has the bug, `5.4.2` has the bug, `5.9.3` does not have it
- Update first: `descope/descope-js`, `packages/widgets/user-profile-widget/src/lib/index.ts`, about https://github.com/microsoft/TypeScript/issues/42873. The bug is in `typescript 5.4.5`, which the project uses (read from pnpm-lock.yaml). The first one we tested without the bug is `typescript 5.9.3`. Versions tried: `4.1.5` has the bug, `5.4.5` has the bug, `5.9.3` does not have it
- Update first: `hyanmandian/micro-easy`, `src/utils.ts`, about https://github.com/Microsoft/TypeScript/issues/19370. The bug is in `typescript 3.8.3`, which the project uses (read from package-lock.json). The first one we tested without the bug is `typescript 4.9.5`. Versions tried: `2.5.3` has the bug, `3.8.3` has the bug, `3.9.5` has the bug, `3.9.10` has the bug, `4.9.5` does not have it
- Update first: `magichourhq/magic-hour-node`, `src/core/zod.ts`, about https://github.com/colinhacks/zod/issues/3730. The bug is in `zod 3.24.1`, which the project uses (read from package-lock.json). The first one we tested without the bug is `zod 4.4.1`. Versions tried: `3.23.8` has the bug, `3.24.1` has the bug, `3.25.76` has the bug, `4.4.1` does not have it
- Update first: `joebowbeer/regsync`, `src/util.ts`, about https://github.com/sindresorhus/got/issues/1090. The bug is in `got 10.7.0`, which the project uses (read from package-lock.json). The first one we tested without the bug is `got 11.8.6`. Versions tried: `10.6.0` has the bug, `10.7.0` has the bug, `11.8.6` does not have it
- Update first: `CrownFramework/svelte-summit`, `src/hydrate.ts`, about https://github.com/sveltejs/svelte/issues/4056. The bug is in `svelte 3.50.0`, which the project uses (read from package-lock.json). The first one we tested without the bug is `svelte 5.13.0`. Versions tried: `3.16.0` has the bug, `3.50.0` has the bug, `3.59.2` has the bug, `4.2.20` has the bug, `5.13.0` does not have it
- Update first: `mattjennings/merlyn`, `examples/megabot/src/lib/util/svelte.ts`, about https://github.com/sveltejs/svelte/issues/4056. The bug is in `svelte 3.49.0`, which the project uses (read from pnpm-lock.yaml). The first one we tested without the bug is `svelte 5.13.0`. Versions tried: `3.16.0` has the bug, `3.49.0` has the bug, `3.59.2` has the bug, `4.2.20` has the bug, `5.13.0` does not have it, each together with `jsdom 29.1.1` (a helper, not from the project)
- Update first: `esmbly/esmbly`, `packages/cli/tests/commands/run.test.ts`, about https://github.com/yargs/yargs/issues/1069. The bug is in `yargs 13.2.2`, which the project uses (read from packages/cli/yarn.lock). The first one we tested without the bug is `yargs 17.7.3`. Versions tried: `11.0.0` has the bug, `13.2.2` has the bug, `13.3.2` has the bug, `14.2.3` has the bug, `15.4.1` has the bug, `16.2.2` has the bug, `17.7.3` does not have it, `18.2.0` does not have it
- Update first: `notaphplover/one-game`, `packages/backend/apps/user/backend-user-application/src/users/application/handlers/CreateUserUseCaseHandler.spec.ts`, about https://github.com/jestjs/jest/issues/14874. The bug is in `jest 29.7.0`, which the project uses (read from packages/backend/apps/user/backend-user-application/package.json). The first one we tested without the bug is `jest 30.5.2`. Versions tried: `29.6.4` has the bug, `29.7.0` has the bug, `30.5.2` does not have it
- `gcanti/io-ts`, `src/index.ts`, about https://github.com/Microsoft/TypeScript/issues/13455. The probe did not show the bug in `typescript 2.2.1`, so it proves nothing. Versions tried: `2.1.5` does not have it, `2.2.1` does not have it, `4.9.5` does not have it, `5.0.2` does not have it, `5.1.3` does not have it
- `neoclide/coc-tsserver`, `src/server/features/completionItemProvider.ts`, about https://github.com/Microsoft/TypeScript/issues/27321. The probe did not show the bug in `typescript 3.0.3`, so it proves nothing. Versions tried: `3.0.3` does not have it, `5.9.3` does not have it, `6.0.2` does not have it, `6.0.3` does not have it
- `porsche-design-system/porsche-design-system`, `packages/components/src/utils/dom/getDirectChildHTMLElement.ts`, about https://github.com/jsdom/jsdom/issues/3141. The probe did not show the bug in `jsdom 20.0.0`, so it proves nothing. Versions tried: `16.5.1` does not have it, `20.0.0` does not have it, `30.1.3` does not have it, `31.0.0` does not have it, `31.0.1` does not have it
- `porsche-design-system/porsche-design-system`, `packages/components/src/utils/dom/getDirectChildHTMLElements.ts`, about https://github.com/jsdom/jsdom/issues/3141. The probe did not show the bug in `jsdom 20.0.0`, so it proves nothing. Versions tried: `16.5.1` does not have it, `20.0.0` does not have it, `30.1.3` does not have it, `31.0.0` does not have it, `31.0.1` does not have it
- `porsche-design-system/porsche-design-system`, `packages/components/src/utils/validation/getOnlyChildOfKindHTMLElementOrThrow.spec.ts`, about https://github.com/jsdom/jsdom/issues/2998. The probe did not show the bug in `jsdom 26.0.0`, so it proves nothing. Versions tried: `16.2.2` could not tell, `26.0.0` does not have it, `30.1.3` does not have it, `31.0.0` does not have it, `31.0.1` does not have it
- `johnmartel/typescript-template`, `jest.config.ts`, about https://github.com/kulshekhar/ts-jest/issues/917. The probe did not show the bug in `ts-jest 25.2.1`, so it proves nothing. Versions tried: `23.10.5` does not have it, `25.2.1` does not have it, `25.5.1` does not have it, `26.0.0` does not have it, `26.5.0` does not have it
- `sneko/hyperlink-middleware`, `test/watcher.spec.ts`, about https://github.com/facebook/jest/issues/5266. The probe did not show the bug in `jest-environment-jsdom 22.0.5`, so it proves nothing. Versions tried: `22.0.5` does not have it, `27.5.1` does not have it, `28.0.0` does not have it, `28.1.0` does not have it
- `virajp/linter`, `src/plugins/typescript/rules/no-floating-promises.ts`, about https://github.com/typescript-eslint/typescript-eslint/issues/11947. The probe did not show the bug in `typescript 5.9.3`, so it proves nothing. Versions tried: `5.9.3` does not have it, `6.0.2` does not have it, `6.0.3` does not have it, each together with `@typescript-eslint/eslint-plugin 8.77.0` (a helper, not from the project), each together with `bootstrap-vue-next 1.5.1` (a helper, not from the project), each together with `vue 3.5.48` (a helper, not from the project)
- `ceramicnetwork/js-ceramic`, `packages/streamid/src/commit-id.ts`, about https://github.com/babel/babel/issues/4452. The probe did not show the bug in `@babel/plugin-transform-classes 7.0.0`, so it proves nothing. Versions tried: `7.0.0` does not have it, `7.18.9` does not have it, `8.1.7` does not have it
- Look at the patch for `xxscreeps-index-typescript-10530-5fb7f5`: something new went wrong when it was tried in its project
- Look at the patch for `genshin-list-schema-zod-4143-b65044`: something new went wrong when it was tried in its project
- Before you use a patch whose tests were not run, run the project's own tests. The probes are about the packages, not about the patches

## What went wrong

Nothing.

## What was not tested

Tests of the project were run for 3 patches, on GitHub, and only the ones named under each. No project's own test suite was run for any other note.

### Our probe could not tell

- `brillout/react-streaming`, `src/shared/useSuspense.ts`, about https://github.com/facebook/react/issues/24669. 18.1.0 exited 2, 2, 2; 18.3.1 exited 2, 2, 2; 19.0.0 exited 2, 2, 2; 19.2.3 (current) exited 1, 1, 1; 19.3.1 exited 2, 2, 2. The one repair changed nothing: I changed nothing in \`probe.mjs\`, because this bug can't be tested in run B's setup. I inferred this from the printed output and didn't run anything. - \*\*Run A worked:\*\* it saw the ID change between retries and correctly exited 1. - \*\*Run B crashed before the test started:\*\* \`react-dom/client\` failed while loading, when it tried to read \`S\` from shared internals that the installed \`react\` doesn't have. That points to a React 19 \`react-dom\` paired with an older \`react\`, probably 18 or earlier. -

## The clock

- start: 2026-12-23 10:14:57 UTC
- end: 2026-12-23 12:41:19 UTC
- longest unbroken stretch: 2 h 26 min, with 2 h 26 min of working time
- working time: 2 h 26 min
- waiting time: 0 s
- gaps: 0
- restarts: 0
- FAIL: the most working time in one stretch without a restart or gap is 2 h 26 min, 6 h are needed

## Verdicts

2 probes could not tell at first and got one try at a repair. Changed and judged again: 1, of which 0 still could not tell. Left as it was: 1.

| Verdict | Notes | Of these with a repaired probe |
|---|---|---|
| `healed` | 8 | 0 |
| `update_first` | 22 | 0 |
| `still_broken` | 48 | 1 |
| `not_reproduced` | 9 | 0 |
| `could_not_tell` | 1 | 0 |
| `flaky` | 0 | 0 |
| `not_a_workaround` | 0 | 0 |
| `not_fixed_upstream` | 0 | 0 |
| `cannot_test` | 0 | 0 |
| `error` | 0 | 0 |

