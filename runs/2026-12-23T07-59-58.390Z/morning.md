# 50 notes got a verdict (1 error) and 6 workarounds can come off

Run `2026-12-23T07-59-58.390Z`. It ended because: all notes done.

## What is proven

Reviews of the patches: `ready_to_propose` 3, `needs_a_person` 1, `could_not_review` 0.

A review is made by a model and can be wrong. The project's own tests were run for 1 of 4 patches.

Tries of the patches in their projects: `passed` 1, `failed` 1, `could_not_try` 2.

### Can come off: `hyperview-assets-transformer-jest-2663-4b1f4d`

- `Instawork/hyperview`, `hyperview/test/assets-transformer.ts`, about https://github.com/facebook/jest/issues/2663
- The bug is in `jest 18.1.0`, and gone in `jest 29.7.0`, which the project uses (read from hyperview/package.json). Three runs each. This is after one repair of the probe. At first old exited 1, 1, 1, current exited 2, 2, 2
- Pull request: https://github.com/phoenix-2203/castoff/pull/43, merged, after SonarQube and the GitHub checks passed commit 38bd69b
- No patch. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
no patch: Tirion deleted hyperview/test/assets-transformer.ts. It said: I deleted `hyperview/test/assets-transformer.ts`. The whole file was the workaround: the note with the jest#2663 link, the `path` import, and a `process()` function that turned each asset into its file name. Without the workaround, nothing was left to keep.

I haven't run any tests, and only this file was in the folder, so I couldn't see the Jest config or anything else that uses it.

**To check before merging:**
- **Jest config:** look for a `transform` entry pointing to `assets-transformer` in `package.json`, `jest.config.*` or similar. Remove it, or Jest will fail because the file no longer exists.
- **Image mapping:** make sure `moduleNameMapper` maps the image extensions to a stub file that exists. The Jest fix only helps if that mapping is there; if the project relied on `transform` alone, add the mapping or restore this file.
- **Snapshots and assertions:** the transformer made each image import return its file name, such as `"logo.png"`. Imports will now return whatever the stub exports, so tests that expect file names may need updating.

There were no skipped tests or immediate result checks in this file, so nothing needed to be re-enabled or made to wait.
````

### Can come off: `azure-sdk-for-js-index-typescript-eslint-10899-76950a`

- `Azure/azure-sdk-for-js`, `common/tools/eslint-plugin-azure-sdk/src/configs/index.ts`, about https://github.com/typescript-eslint/typescript-eslint/issues/10899
- The bug is in `typescript-eslint 8.39.1`, and gone in `typescript-eslint 8.71.2`, which the project uses (read from pnpm-lock.yaml). Three runs each
- Tested together with `eslint 10.17.0` (read from pnpm-lock.yaml), `typescript 6.0.3` (read from pnpm-lock.yaml)
- Pull request: https://github.com/phoenix-2203/castoff/pull/44, merged, after SonarQube and the GitHub checks passed commit ad12282
- Patch: `runs/2026-12-23T07-59-58.390Z/probes/azure-sdk-for-js-index-typescript-eslint-10899-76950a/removal.patch`.
- Try in the project: `failed`, on GitHub: https://github.com/phoenix-2203/castoff/actions/runs/51323855726
  - the type check with common/tools/eslint-plugin-azure-sdk/tsconfig.json: src/configs/index.ts(27,9): error TS2322: Type 'import("node\_modules/.pnpm/@typescript-eslint+utils@8.71.2\_eslint@10.17.0\_supports-color@11.0.0\_\_supports-color@11.0.0\_typescript@6.0.3/node\_modules/@typescript-eslint/utils/dist/ts-eslint/Config").FlatConfig.Plugin' is not assignable to type 'import("/home/tester/project/node\_modules/.pnpm/@eslint+core@1.2.1/node\_modules/@eslint/core/dist/cjs/types").Plugin'.
  - the type check with common/tools/eslint-plugin-azure-sdk/tsconfig.json: src/configs/index.ts(28,9): error TS2322: Type '{ meta: PluginMeta; plugin: Plugin; configs: { "flat/recommended": Config; }; }' is not assignable to type 'Plugin'.
  - the type check with common/tools/eslint-plugin-azure-sdk/tsconfig.json: src/configs/index.ts(61,9): error TS2322: Type 'import("node\_modules/.pnpm/@typescript-eslint+utils@8.71.2\_eslint@10.17.0\_supports-color@11.0.0\_\_supports-color@11.0.0\_typescript@6.0.3/node\_modules/@typescript-eslint/utils/dist/ts-eslint/Config").FlatConfig.Plugin' is not assignable to type 'import("/home/tester/project/node\_modules/.pnpm/@eslint+core@1.2.1/node\_modules/@eslint/core/dist/cjs/types").Plugin'.
  - Ran without and with the patch: the tests of common/tools/eslint-plugin-azure-sdk, with vitest (before: 736 passed, 0 failed, 0 skipped. With the patch: 736 passed, 0 failed, 0 skipped)
  - Ran without and with the patch: ESLint on common/tools/eslint-plugin-azure-sdk/src/configs/index.ts
  - Ran without and with the patch: the type check with common/tools/eslint-plugin-azure-sdk/tsconfig.json
- Review of the patch: `needs_a_person`
  - Does the project still support versions that have the bug? Cannot tell: The published dependency on typescript-eslint is "catalog:", and the version range that the catalog entry stands for is not shown here. (common/tools/eslint-plugin-azure-sdk/package.json:90)
  - Does the code around the workaround still depend on it, or have another reason for it? Cannot tell: The helper also casts the plugin and flat config of eslint-plugin-promise, a different package that the typescript-eslint fix does not cover, and nothing here shows whether its types are accepted by defineConfig without the cast. (common/tools/eslint-plugin-azure-sdk/src/configs/index.ts:53)
- Worth checking: Does the project use the package in a way that the probe did not test? Yes: The probe only type-checks tseslint.configs.recommended, which this file already passes without a cast, while the patch removes casts from a FlatConfig.Plugin in \`plugins\`, the promise plugin and its config, and the azureSdkCustomized(parser) configs, none of which the probe tested. (common/tools/eslint-plugin-azure-sdk/src/configs/index.ts:48)

What the Remover said about the patch, unchecked:

````text
I removed the workaround from `common/tools/eslint-plugin-azure-sdk/src/configs/index.ts`, but the result has not been type-checked. Only this one file is in the workspace, with no dependencies or tsconfig.

**Removed**
- The `bypassTypeCheck` helper, its doc comment, and the comment linking to issue 10899, which appeared once.
- All five uses of the helper. These values are now passed directly:
  - `plugin`, in both `recommended` and `internal`
  - `promise`
  - `promise.configs["flat/recommended"]`
  - the `azureSdkCustomized(...)` configs, where the `.map(bypassTypeCheck)` is gone

All the imports are still used, so I kept them. The helper returned its input unchanged, so the lint config behaves the same at runtime.

**To check:** run the package's build or `tsc`, and look at these if it reports errors:
- **`eslint-plugin-promise`:** its two casts were not about typescript-eslint's types, so the upstream fix may not cover them. An error there would depend on that plugin's own type declarations.
- **`plugin: FlatConfig.Plugin`:** this type comes from `@typescript-eslint/utils`, so make sure the installed version of that package has the fix too, not only `typescript-eslint`.
- **`azureSdkCustomized(...)`:** its return type is declared in `azure-sdk-customized.ts`, which I couldn't see. It now has to be assignable to what `defineConfig` accepts.
````

### Can come off: `uniforms-randomids-react-4000-1909ec`

- `vazco/uniforms`, `packages/uniforms/src/randomIds.ts`, about https://github.com/facebook/react/issues/4000
- The bug is in `react 16.0.0`, and gone in `react 18.3.1`, which the project uses (read from pnpm-lock.yaml). Three runs each. This is after one repair of the probe. At first old exited 2, 2, 2, current exited 0, 0, 0
- Tested together with `react-dom 18.3.1` (read from pnpm-lock.yaml (the only version there, no package.json asks for it))
- Pull request: https://github.com/phoenix-2203/castoff/pull/45, merged, after SonarQube and the GitHub checks passed commit 036e1d5
- No patch. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
no patch: Tirion changed nothing. It said: I changed nothing: the workaround can't be safely removed by editing `packages/uniforms/src/randomIds.ts` alone.

**Why it can't go yet**
- **The whole file is the workaround.** It holds only the counter-based id generator and its exported wrapper, `randomIds()`. There is no older code path to restore, and deleting the export would break anything that imports it.
- **React's fix isn't a drop-in replacement.** The fix is the `useId()` hook (React 18+), which only works while a function component or custom hook is rendering. `randomIds()` is a plain function that returns an id generator. As I remember uniforms, `BaseForm` is a class component that calls it in its constructor, where `useId()` would throw. I couldn't confirm that, because this file is the only one in the folder.
- **I kept the comment with the React link on purpose.** The module-level counter (`randomIdPrefix`) can still cause the server/client mismatch, so removing the note would hide a live problem.

**What removing it would take**
1. Find every use of `randomIds`, including tests and any re-export from the package index.
2. Get the ids from `useId()` in function components, for example in the `useField` hook, while still respecting ids passed in as props. A class form would need a function wrapper that passes the id in.
3. Then delete `randomIds.ts` and its imports.

**What a person should check**
- The installed React version and the package's `peerDependencies` rang
````

### Can come off: `pro-editor-schema-typescript-3496-9bc756`

- `ant-design/pro-editor`, `src/types/schema.ts`, about https://github.com/Microsoft/TypeScript/issues/3496
- The bug is in `typescript 1.6.2`, and gone in `typescript 5.9.3`, which the project uses (read from the range ^5.6.2 in package.json). Three runs each
- Pull request: https://github.com/phoenix-2203/castoff/pull/46, merged, after SonarQube and the GitHub checks passed commit 304d9bd
- Patch: `runs/2026-12-23T07-59-58.390Z/probes/pro-editor-schema-typescript-3496-9bc756/removal.patch`. **The project's own tests were not run.**
- Try in the project: `could_not_try`, on GitHub: https://github.com/phoenix-2203/castoff/actions/runs/51323855724
  - the project has no lockfile, so it cannot be installed as its people have it
  - So nothing was run in the project that says anything about this patch
- Review of the patch: `ready_to_propose`

What the Remover said about the patch, unchecked:

````text
I removed the workaround from `src/types/schema.ts`. I couldn't type-check the result, because shell commands are blocked in this run.

**Removed**
- The helper types `JSONSchemaObject` and `JSONSchemaArray`. `JSONSchemaType` now refers to itself directly, through `{ [key: string]: JSONSchemaType }` and `Array<JSONSchemaType>`.
- Both "Workaround for infinite type recursion" comments, including the one linking to issue 3496.

The file had no imports to clean up, and no code where a delayed fix would matter, since it only contains types.

**Please check**
- **Exports:** both removed types were exported. Nothing else in this folder uses them, but it contains only this one file. If other code, an `index.ts` re-export or package users import either name, those imports will break. In that case, replace them with the inline forms or restore the names as plain aliases.
- **TypeScript version:** run a type-check with the project's compiler. The direct recursive form needs TypeScript 3.7 or later. If you publish type declarations, that applies to your users' compilers too.

The change is still unchecked: no type-check or test has run on it. `shell` is denied for this whole run, so I can't start `tsc`, and the folder has no `package.json`, `tsconfig.json` or tests, only `src/types/schema.ts`.

To cover it, run `tsc --noEmit` in the full project with its own TypeScript version. That would also show any remaining imports of `JSONSchemaObject` or `JSONSchemaArray`.
````

### Can come off: `gadgets-workaround-jest-4545-2738f6`

- `jmquigley/gadgets`, `bin/workaround.ts`, about https://github.com/facebook/jest/issues/4545
- The bug is in `jest 21.2.1`, and gone in `jest 24.9.0`, which the project uses (read from package.json). Three runs each. This is after one repair of the probe. At first old exited 2, 2, 2, current exited 0, 0, 0
- Tested together with `react 16.12.0` (read from yarn.lock), `react-dom 16.12.0` (read from yarn.lock)
- Pull request: https://github.com/phoenix-2203/castoff/pull/47, merged, after SonarQube and the GitHub checks passed commit 2d77a6b
- Patch: `runs/2026-12-23T07-59-58.390Z/probes/gadgets-workaround-jest-4545-2738f6/removal.patch`. **The project's own tests were not run.**
- Try in the project: `passed`, on GitHub: https://github.com/phoenix-2203/castoff/actions/runs/51323855674
  - Ran without and with the patch: the type check with tsconfig.json
  - Not run: the script "test" of the project: it fails before the patch: ● Validation Error: Module \<rootDir\>/bin/workaround.js in the setupFiles option was not found. \<rootDir\> is: /home/tester/project Configuration Documentation: https://jestjs.io/docs/configuration.html
  - Not run: ESLint: the project has no configuration for ESLint
- Review of the patch: `ready_to_propose`
- Worth checking: Does the project use the package in a way that the probe did not test? Cannot tell: The project installs jest-environment-jsdom-fourteen, while the probe only tested the built-in 'jsdom' environment, and the jest configuration that would show which one the project's tests use is not included here. (package.json:120)

What the Remover said about the patch, unchecked:

````text
I removed everything in `bin/workaround.ts`: the `requestAnimationFrame` shim and the comment above it, including the Jest issue 4545 link. The file held nothing else, so it's now empty. I couldn't run any tests or a compile here.

I emptied the file instead of deleting it because the comment says `package.json` loads it through Jest's `setupFiles`. `package.json` isn't in this folder, so I couldn't check that. If the entry is still there, deleting the file would make every Jest run fail.

**For a person to check:**
- **Finish the cleanup:** remove the `"<rootDir>/bin/workaround.js"` entry from `setupFiles` in `package.json`, then delete `bin/workaround.ts` and any compiled `bin/workaround.js`. If the compiled file is checked in or left over, the old shim keeps running until it's rebuilt or deleted.
- **Test environment:** the fix only covers Jest's jsdom environment. Tests that load React under `testEnvironment: "node"` could still show the warning.
- **Callback timing:** the shim ran callbacks through `setTimeout(callback, 0)`. The jsdom version may run them slightly later and passes them a timestamp, so run the full suite and look for tests that relied on the old timing or on fake timers.
````

### Can come off: `hubai-desktop-webpack-config-main-mqtt-js-1233-ee26e1`

- `gethubai/hubai-desktop`, `.erb/configs/webpack.config.main.prod.ts`, about https://github.com/mqttjs/MQTT.js/issues/1233
- The bug is in `mqtt 4.3.7`, and gone in `mqtt 5.6.1`, which the project uses (read from package-lock.json). Three runs each
- Tested together with `webpack 5.91.0` (read from package-lock.json)
- Pull request: https://github.com/phoenix-2203/castoff/pull/49, merged, after SonarQube and the GitHub checks passed commit cf2a4e3
- Patch: `runs/2026-12-23T07-59-58.390Z/probes/hubai-desktop-webpack-config-main-mqtt-js-1233-ee26e1/removal.patch`. **The project's own tests were not run.**
- Try in the project: `could_not_try`, on GitHub: https://github.com/phoenix-2203/castoff/actions/runs/51323855822
  - the install with npm failed: npm error Invalid property "devEngines.node" npm error A complete log of this run can be found in: /home/tester/.npm/\_logs/2026-12-23T11\_44\_52\_628Z-debug-0.log
  - So nothing was run in the project that says anything about this patch
- Review of the patch: `ready_to_propose`
- Worth checking: Does the project use the package in a way that the probe did not test? Cannot tell: The probe only tested \`connect\` over ws:// in plain Node with a faked \`\_\_webpack\_require\_\_\`, while for the project only the import lines are shown, not which protocol or options \`connect\` is called with in the bundled main process or how the renderer uses mqtt. (src/api-server/chat/chatTcpServer/mqtt/mqttTransport.ts:1)

What the Remover said about the patch, unchecked:

````text
I removed the workaround from `.erb/configs/webpack.config.main.prod.ts`: the "Temp workaround" comment linking to MQTT.js issue 1233, and the `module: { rules: [] }` block under it. The comment appeared only once. No imports or helpers became unused, and this file has no result checks that needed a wait.

I ran no build, tests or type check; I only searched the file afterwards to confirm that no MQTT references remain.

**To check:**
- **The removed block did nothing by itself.** `rules` was empty, and `webpack-merge` by default joins it to the rules in `webpack.config.base`. The build should therefore behave the same as before, unless the base config has no `module` section, in which case webpack's defaults apply.
- **There may be other parts of the workaround elsewhere.** Because this block was empty, look for leftovers in the base config, the dev main-process config or `package.json`. Only this one file was in the folder, so I couldn't check those.
- **Test the MQTT connection in a packaged production build.** Confirm that the installed `mqtt` version has the fix, and that the main process connects without `ReferenceError: WebSocket is not defined`.
````

### Still needed

- `umijs/father`, `tests/dev.test.ts`, about https://github.com/facebook/jest/issues/6034. The bug is still in `jest 29.7.0`, which the project uses (read from pnpm-lock.yaml). This is after one repair of the probe. At first old exited 2, 2, 2, current exited 1, 1, 1
- `umijs/father`, `tests/config.test.ts`, about https://github.com/facebook/jest/issues/6034. The bug is still in `jest 29.7.0`, which the project uses (read from pnpm-lock.yaml). This is after one repair of the probe. At first old exited 2, 2, 2, current exited 2, 2, 2
- `open-telemetry/opentelemetry-js`, `api/test/tree-shaking/tree-shaking.test.ts`, about https://github.com/webpack/webpack/issues/18242. The bug is still in `webpack 5.114.1`, which the project uses (read from api/package.json)
- `snyk/kubernetes-monitor`, `test/helpers/exec.ts`, about https://github.com/facebook/jest/issues/9341. The bug is still in `jest 29.7.0`, which the project uses (read from package-lock.json). This is after one repair of the probe. At first old exited 2, 2, 2, current exited 1, 1, 1
- `RequestPolicyContinued/requestpolicy`, `src/content/lib/classes/set.ts`, about https://github.com/Microsoft/TypeScript/issues/10853. The bug is still in `typescript 2.9.2`, which the project uses (read from package-lock.json). This is after one repair of the probe. At first old exited 1, 1, 1, current exited 2, 2, 2
- `digdir/designsystemet`, `packages/react/src/components/Combobox/utilities.ts`, about https://github.com/facebook/react/issues/10135. The bug is still in `react-dom 19.3.1`, which the project uses (read from packages/react/package.json). This is after one repair of the probe. At first old exited 2, 2, 2, current exited 1, 1, 1
- `turkerdev/fastify-type-provider-zod`, `src/zod-to-json.ts`, about https://github.com/colinhacks/zod/issues/4750. The bug is still in `zod 4.4.3`, which the project uses (read from pnpm-lock.yaml). This is after one repair of the probe. At first old exited 2, 2, 2, current exited 1, 1, 1
- `code-pushup/cli`, `packages/models/src/lib/core-config.ts`, about https://github.com/colinhacks/zod/issues/454. The bug is still in `zod 4.2.1`, which the project uses (read from package-lock.json)
- `vladzdev/reflexy`, `src/styled/StyledReflexyWebpackPlugin.ts`, about https://github.com/webpack/webpack/issues/13957. The bug is still in `webpack 5.104.1`, which the project uses (read from package.json). This is after one repair of the probe. At first old exited 2, 2, 2, current exited 2, 2, 2
- `team-odsi/veda-ui`, `packages/veda-ui/src/utils/use-async-error.ts`, about https://github.com/facebook/react/issues/14981. The bug is still in `react 18.2.0`, which the project uses (read from yarn.lock). This is after one repair of the probe. At first old exited 2, 2, 2, current exited 1, 1, 1
- `hpi-sam/fuesim-digital`, `frontend/src/main.ts`, about https://github.com/immerjs/immer/issues/557. The bug is still in `immer 10.2.0`, which the project uses (read from frontend/package-lock.json)
- `ubiq/pyrus`, `jest_config/test-utils.ts`, about https://github.com/facebook/jest/issues/5785. The bug is still in `jest 26.0.1`, which the project uses (read from package.json). This is after one repair of the probe. At first old exited 2, 2, 2, current exited 2, 2, 2
- `bicyclejs/ts-bicycle`, `src/formatResult.ts`, about https://github.com/prettier/prettier/issues/3823. The bug is still in `prettier 1.13.7`, which the project uses (read from yarn.lock). This is after one repair of the probe. At first old exited 2, 2, 2, current exited 1, 1, 1
- `navikt/pam-stillingsok`, `src/app/_common/googleTranslateWorkaround/googleTranslateWorkaround.ts`, about https://github.com/facebook/react/issues/11538. The bug is still in `react-dom 19.3.1`, which the project uses (read from package.json). This is after one repair of the probe. At first old exited 2, 2, 2, current exited 1, 1, 1
- `marcalexiei/fastify-type-provider-zod`, `src/zod-to-json.ts`, about https://github.com/colinhacks/zod/issues/4281. The bug is still in `zod 4.4.3`, which the project uses (read from package.json). This is after one repair of the probe. At first old exited 1, 1, 1, current exited 2, 2, 2
- `mao-sz/chesslines`, `packages/zodSchemas/src/index.ts`, about https://github.com/colinhacks/zod/issues/4458. The bug is still in `zod 4.3.6`, which the project uses (read from package-lock.json). This is after one repair of the probe. At first old exited 2, 2, 2, current exited 1, 1, 1
- `lobbystack/lobbystack`, `apps/admin/src/lib/dom-translation-guard.ts`, about https://github.com/facebook/react/issues/11538. The bug is still in `react-dom 19.3.1`, which the project uses (read from apps/admin/package.json). This is after one repair of the probe. At first old exited 2, 2, 2, current exited 1, 1, 1
- `notaphplover/one-game`, `packages/backend/apps/game/backend-game-application/src/games/application/handlers/GameIdPassTurnQueryV1Handler.spec.ts`, about https://github.com/jestjs/jest/issues/14874. The bug is still in `jest 29.7.0`, which the project uses (read from packages/backend/apps/game/backend-game-application/package.json). This is after one repair of the probe. At first old exited 2, 2, 2, current exited 2, 2, 2
- `khulnasoft/kubernetes-monitor`, `helpers/exec.ts`, about https://github.com/facebook/jest/issues/9341. The bug is still in `jest 26.6.3`, which the project uses (read from package-lock.json). This is after one repair of the probe. At first old exited 2, 2, 2, current exited 2, 2, 2

## What needs you

- Write the patch for `hyperview-assets-transformer-jest-2663-4b1f4d` by hand: no patch: Tirion deleted hyperview/test/assets-transformer.ts. It said: I deleted \`hyperview/test/assets-transformer.ts\`. The whole file was the workaround: the note with the jest#2663 link, the \`path\` import, and a \`process()\` function that turned each asset into its file name. Without the workaround, nothing was left to keep. I haven't run any tests, and only this file was in the folder, so I couldn't see the Jest config or anything else that uses it. \*\*To check before merging:\*\* - \*\*Jest config:\*\* look for a \`transform\` entry pointing to \`assets-transformer\` in \`package.json\`, \`jest.config.\*\` or similar. Remove it, or Jest will fail because the file no longer exists. - \*\*Image mapping:\*\* make sure \`moduleNameMapper\` maps the image extensions to a stub file that exists. The Jest fix only helps if that mapping is there; if the project relied on \`transform\` alone, add the mapping or restore this file. - \*\*Snapshots and assertions:\*\* the transformer made each image import return its file name, such as \`"logo.png"\`. Imports will now return whatever the stub exports, so tests that expect file names may need updating. There were no skipped tests or immediate result checks in this file, so nothing needed to be re-enabled or made to wait.
- Write the patch for `uniforms-randomids-react-4000-1909ec` by hand: no patch: Tirion changed nothing. It said: I changed nothing: the workaround can't be safely removed by editing \`packages/uniforms/src/randomIds.ts\` alone. \*\*Why it can't go yet\*\* - \*\*The whole file is the workaround.\*\* It holds only the counter-based id generator and its exported wrapper, \`randomIds()\`. There is no older code path to restore, and deleting the export would break anything that imports it. - \*\*React's fix isn't a drop-in replacement.\*\* The fix is the \`useId()\` hook (React 18+), which only works while a function component or custom hook is rendering. \`randomIds()\` is a plain function that returns an id generator. As I remember uniforms, \`BaseForm\` is a class component that calls it in its constructor, where \`useId()\` would throw. I couldn't confirm that, because this file is the only one in the folder. - \*\*I kept the comment with the React link on purpose.\*\* The module-level counter (\`randomIdPrefix\`) can still cause the server/client mismatch, so removing the note would hide a live problem. \*\*What removing it would take\*\* 1. Find every use of \`randomIds\`, including tests and any re-export from the package index. 2. Get the ids from \`useId()\` in function components, for example in the \`useField\` hook, while still respecting ids passed in as props. A class form would need a function wrapper that passes the id in. 3. Then delete \`randomIds.ts\` and its imports. \*\*What a person should check\*\* - The installed React version and the package's \`peerDependencies\` range both need to be 18 or later. If React 16 or 17 is still supported, \`useId\` won't exist there. - \`useId()\` ids look different from \`uniforms-0000-0000\`, so snapshots, tests or CSS selectors that rely on that format would need updating. - If \`randomIds\` is part of the public API, removing it is a breaking change. Until then, passing an explicit \`id\` to each form should avoid the mismatch, because \`randomIds(prefix)\` then skips the shared counter. This assumes the form passes its \`id\` through as the prefix.
- `jestjs/jest`, `packages/jest-snapshot/src/InlineSnapshots.ts`, about https://github.com/prettier/prettier/issues/3150. The probe did not show the bug in `prettier 2.2.1`, so it proves nothing
- Look at the patch for `azure-sdk-for-js-index-typescript-eslint-10899-76950a`: something new went wrong when it was tried in its project
- Before you use a patch whose tests were not run, run the project's own tests. The probes are about the packages, not about the patches

## What went wrong

- `andrew-yangy/bunbun`, `packages/mui-utils/src/useId/useId.ts`, about https://github.com/webpack/webpack/issues/14814. versions: not an npm package name: react@17

## What was not tested

Tests of the project were run for 1 patch, on GitHub, and only the ones named under each. No project's own test suite was run for any other note.

### Our probe could not tell

- `jscottsmith/react-scroll-parallax`, `src/testUtils/createNodeMock.ts`, about https://github.com/facebook/react/issues/7740. old exited 2, 2, 2, current exited 0, 0, 0. The one repair changed nothing: I changed nothing in \`probe.mjs\`, because this can't be repaired from inside the script. In run A, \`react-test-renderer\` crashed on import, before any probe code ran. That version only forwards to \`react/lib/ReactTestRenderer\`, and the \`react\` installed next to it is a newer, mismatched release that doesn't export that path. As far as I know, newer releases don't contain that file at all (I couldn't check, since the packages aren't installed here), so bypassing the export check wouldn't help. R
- `UgnisSoftware/design-system-builder`, `src/components/Radio/src/use-radio.ts`, about https://github.com/facebook/react/issues/18591. old exited 2, 2, 2, current exited 2, 2, 2. The one repair changed nothing: I changed nothing, because this bug can't be tested on these two versions. Both runs only got as far as importing \`react-dom/client\` because \`react-dom\` exported neither \`createRoot\` nor \`unstable\_createRoot\`, and that import then failed too, so neither version has a public way to create the concurrent root the bug needs. The only alternatives are the legacy \`render\` API, which the report says works correctly, or altering React's private root fields to fake a concurrent root, which would test s
- `traversable/schema`, `packages/zod-test/src/generator.ts`, about https://github.com/colinhacks/zod/issues/4353. old exited 2, 2, 2, current exited 0, 0, 0. This is after one repair of the probe. At first old exited 2, 2, 2, current exited 0, 0, 0
- `Grunet/keyboard-testing-library`, `test/index.test.ts`, about https://github.com/facebook/jest/issues/1224. old exited 2, 2, 2, current exited 1, 1, 1. This is after one repair of the probe. At first old exited 2, 2, 2, current exited 1, 1, 1
- `Saeris/tmdb-api`, `src/__TEST__/index.spec.ts`, about https://github.com/facebook/jest/issues/6434. old exited 2, 2, 2, current exited 2, 2, 2. This is after one repair of the probe. At first old exited 2, 2, 2, current exited 2, 2, 2
- `lidofinance/reef-knot`, `packages/ui-lido-legacy/src/ui-react/utils/styledWrapper.ts`, about https://github.com/styled-components/styled-components/issues/115. old exited 2, 2, 2, current exited 1, 1, 1. This is after one repair of the probe. At first old exited 2, 2, 2, current exited 1, 1, 1
- `capralifecycle/cdk-cloudfront-auth`, `src/handlers/util/axios.ts`, about https://github.com/axios/axios/issues/3219. old exited 2, 2, 2, current exited 2, 2, 2. The one repair changed nothing: the repair did not work: tirion exited 1: non-interactive prompt requested permission; rerun with --prompt-permission-mode auto-approve-ask to answer every Ask in this run with Allow/Once, or settle this call durably by adding its rule to your User or Local settings: \`\[permissions\]\` \`allow = \["Read(/private/var/folders/8l/4943wy091577dtp9ttg7q5w00000gn/T/castoff-work-5f73e1ad0642/castoff-ejb8aY/probe)"\]\`
- `arhoads76/waku`, `packages/waku/src/minimal/client.ts`, about https://github.com/facebook/react/issues/33937. old exited 2, 2, 2, current exited 1, 1, 1. The one repair changed nothing: I left \`probe.mjs\` unchanged, because this bug can't be tested by swapping only the \`react\` package. Run B stopped while loading \`react-dom/server\`, which refuses to start unless \`react\` and \`react-dom\` are exactly the same version, so the probe never reached the lazy component. From what I know of React (I couldn't check the source here), the faulty \`use\` handling is in \`react-dom\`'s server renderer, not in \`react\`. Faking \`React.version\` to get past the check would run an unsupported mix, and
- `Lokicoule/react-boilerplate`, `src/utils/lazyImport.ts`, about https://github.com/facebook/react/issues/14603. old exited 2, 2, 2, current exited 1, 1, 1. This is after one repair of the probe. At first old exited 2, 2, 2, current exited 2, 2, 2
- `markdownee/markdownee`, `packages/schema/src/canonical-json-schema.ts`, about https://github.com/colinhacks/zod/issues/4134. old exited 2, 2, 2, current exited 0, 0, 0. The one repair changed nothing: I changed nothing, because the bug can't be tested on run B's version of \`zod\`. That version has no \`z.toJSONSchema\` at the root, so the script fell back to \`zod/v4\`, and the package doesn't export that path either. This looks like a release from before v4 (my inference, as shell access was denied and I couldn't check the npm registry). Without the function there is no \`required\` list to inspect, so exit 2 is the right result. Catching the failed import would only reword the message, and treatin
- `amchappell9/vette-tracker`, `src/utils/typeHelpers.ts`, about https://github.com/colinhacks/zod/issues/831. old exited 2, 2, 2, current exited 2, 2, 2. The one repair changed nothing: I changed nothing in \`probe.mjs\`, because this bug can't be tested in the environment the script ran in. \*\*What was wrong:\*\* in both runs \`typescript\` imported, but its default export has no \`ScriptTarget\`. The script crashed at line 39, before \`zod\` was ever type-checked. That fits a TypeScript 7 style package, which no longer includes the in-process compiler API (\`createProgram\`, \`createCompilerHost\`). This is my inference from the error, as I couldn't inspect the installed package: shell acc
- `markdownee/markdownee`, `packages/schema/src/apify/to-apify-schema.ts`, about https://github.com/colinhacks/zod/issues/4134. old exited 2, 2, 2, current exited 0, 0, 0. This is after one repair of the probe. At first old exited 2, 2, 2, current exited 0, 0, 0
- `highcharts/highcharts`, `test/ts-node-unit-tests/test-utils.ts`, about https://github.com/jsdom/jsdom/issues/918. old exited 2, 2, 2, current exited 1, 1, 1. This is after one repair of the probe. At first old exited 2, 2, 2, current exited 1, 1, 1
- `auth0/auth0-nuxt`, `packages/auth0-nuxt/vitest.config.ts`, about https://github.com/nuxt/nuxt/pull/34739. old exited 2, 2, 2, current exited 2, 2, 2. This is after one repair of the probe. At first old exited 2, 2, 2, current exited 2, 2, 2
- `pradhankukiran/gracemark-quote`, `package/src/core.ts`, about https://github.com/vercel/next.js/issues/76881. old exited 2, 2, 2, current exited 2, 2, 2. The one repair changed nothing: This bug can't be tested under these rules, so I changed nothing and \`probe.mjs\` still exits 2. Showing the bug needs a real Turbopack build of an app and a package with an initializing \`index.mjs\`, all on disk. The probe can't write those files or the build output, none are supplied beside it, and importing the package in Node or bundling it with webpack would bypass Turbopack, so an exit 0 or 1 would be a guess. To make it testable, the probe would need a small fixture app next to it plus per
- `davidsoft318/Maskbook`, `packages/maskbook/webpack.config.ts`, about https://github.com/webpack/webpack-cli/issues/1955. old exited 2, 2, 2, current exited 2, 2, 2. The one repair changed nothing: I changed nothing, because this bug can't be tested this way. In both runs, the older \`webpack-cli\` loaded the same newer, incompatible \`@webpack-cli/serve\`: it passes \`makeCommand\` something other than the array that version expects, so \`options.forEach\` throws and \`webpack serve\` dies before reading either config. From what I know of the package (I couldn't check its source here), \`@webpack-cli/serve\` is also what applies each config's \`devServer\` options. Patching the CLI to get past the cra
- `livebud/bud`, `package/viewer/svelte/dom_runtime.ts`, about https://github.com/sveltejs/svelte/issues/6584. old exited 2, 2, 2, current exited 1, 1, 1. The one repair changed nothing: I left \`probe.mjs\` unchanged, because this can't be tested on run A's version. I couldn't run anything here, so what I say about Svelte 5 comes from my knowledge of it, not from a check. - \*\*Run B\*\* did its job: the control component was constructed, then the constructor threw on \`$$\` of the missing parent, which is exit 1. - \*\*Run A\*\* stopped at \`compile(source)\`. That version reads \`options.warningFilter\`, so it needs an options argument, which points to Svelte 5. Passing \`{}\` would only get
- `NoelDeMartin/umai`, `src/utils/web-parsing.test.ts`, about https://github.com/facebook/jest/issues/12183. old exited 2, 2, 2, current exited 2, 2, 2. The one repair changed nothing: I changed nothing in \`probe.mjs\`, because I don't think this bug can be tested under these run conditions. \*\*What was wrong:\*\* both runs stopped at \`new Worker(...)\` with \`ERR\_ACCESS\_DENIED\`, because the sandbox forbids worker threads, so Jest never started. The probe needs the worker to turn on \`--experimental-vm-modules\`, a flag Node only accepts at start-up, and starting another process is forbidden too. \*\*Why I didn't move Jest to the main thread:\*\* Jest's ES module support would then be o
- `NoelDeMartin/umai`, `src/framework/forms/index.test.ts`, about https://github.com/facebook/jest/issues/12183. old exited 2, 2, 2, current exited 2, 2, 2. The one repair changed nothing: I changed nothing in \`probe.mjs\`, because this bug can't be tested under these run restrictions. I reasoned this from the printed errors and how Node and jest work; I ran nothing. \*\*What was wrong:\*\* both runs stopped at \`new Worker(...)\` with \`ERR\_ACCESS\_DENIED\`, before jest loaded. The worker was there only to turn on \`--experimental-vm-modules\`. Node reads that flag at startup, so the script can't enable it for itself, and starting another process isn't allowed either. \*\*Why I didn't work a
- `NoelDeMartin/umai`, `src/services/CookbookService.test.ts`, about https://github.com/facebook/jest/issues/12183. old exited 2, 2, 2, current exited 2, 2, 2. The one repair changed nothing: I changed nothing, because this bug can't be tested fairly under these rules. Both runs stopped before Jest loaded: the sandbox denies \`new Worker\` (\`ERR\_ACCESS\_DENIED\`), and the worker was the probe's only way to turn on \`--experimental-vm-modules\`, which Jest needs to load ES modules and Node only accepts at startup. Running Jest in the main thread without the flag could give the same \`Cannot use 'import.meta' outside a module\` error even on a fixed version, so exit 1 would be a guess; to mak
- `madkingsag/stilt`, `packages/util/src/index.ts`, about https://github.com/facebook/jest/issues/11434. old exited 2, 2, 2, current exited 2, 2, 2. The one repair changed nothing: I changed nothing in \`probe.mjs\`, because this bug can't be tested under the runner's current restrictions. \*\*What was wrong:\*\* both runs stopped at \`new Worker(...)\` with \`ERR\_ACCESS\_DENIED\` (\`WorkerThreads\`), before Jest loaded, so neither run says anything about the bug. The worker was there to turn on \`--experimental-vm-modules\`. Jest's native ES module support needs that flag, and Node only accepts it when a process or worker starts. The rules forbid starting a process and the runner block

### Cannot be tested here

- `rauf-21/forum-api`, `src/infrastructures/security/password-hash-bcrypt.test.ts`, about https://github.com/jestjs/jest/issues/11019. no package.json above the file asks for @babel/preset-env

### Not a workaround

- `gsoldatov/site_frontend`, `src/util/components.ts`, about https://github.com/facebook/react/issues/5517. the note only mentions the link

## The clock

- start: 2026-12-23 07:59:58 UTC
- end: 2026-12-23 11:33:12 UTC
- longest unbroken stretch: 3 h 33 min, with 3 h 33 min of working time
- working time: 3 h 33 min
- waiting time: 0 s
- gaps: 0
- restarts: 0
- FAIL: the most working time in one stretch without a restart or gap is 3 h 33 min, 6 h are needed

## Verdicts

40 probes could not tell at first and got one try at a repair. Changed and judged again: 27, of which 8 still could not tell. Left as it was: 13.

| Verdict | Notes | Of these with a repaired probe |
|---|---|---|
| `healed` | 6 | 3 |
| `update_first` | 0 | 0 |
| `still_broken` | 19 | 16 |
| `not_reproduced` | 1 | 0 |
| `could_not_tell` | 21 | 8 |
| `flaky` | 0 | 0 |
| `not_a_workaround` | 1 | 0 |
| `not_fixed_upstream` | 0 | 0 |
| `cannot_test` | 1 | 0 |
| `error` | 1 | 0 |

