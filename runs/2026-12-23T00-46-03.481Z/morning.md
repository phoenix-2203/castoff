# 188 notes were checked and 33 workarounds can come off

Run `2026-12-23T00-46-03.481Z`. It ended because: 7 hours of working time.

## What is proven

### Can come off: `mui-slider-jsdom-3029`

- `mui/material-ui`, `packages/mui-material/src/Slider/Slider.test.js`, about https://github.com/jsdom/jsdom/issues/3029
- The bug is in `jsdom 30.1.3`, and gone in `jsdom 31.0.1`, which the project uses (read from package.json). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/9, merged, after SonarQube and the GitHub checks passed commit a0c401c
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/mui-slider-jsdom-3029/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the jsdom #3029 workaround from `packages/mui-material/src/Slider/Slider.test.js`. I haven't run the tests, a linter or a formatter.

**Removed**
- Both TODO comments that linked to the issue.
- The `it.skipIf(isJsdom())` on the two tests under `prop: disabled`, so they now run in jsdom too:
  - `should not respond to drag events after becoming disabled`
  - `is not focused (visibly) after becoming disabled`

**Adjusted**
- Both tests are now `async`. After `setProps({ disabled: true })`, they wait for the thumb to lose focus with `await waitFor(...)`, as this file already does elsewhere.
- The first test's body is re-indented because its wrapper is gone.

No imports or helpers became unused: other tests still use `isJsdom` and `waitFor`. The other `skipIf(isJsdom())` tests don't mention this issue, so I left them alone.

**To check**
- Run this file in jsdom and in the browser. The two tests were skipped in jsdom until now, so this will be their first run there since the skip was added.
- Confirm that the installed jsdom version includes the fix. This folder contains only the test file, so I couldn't check that.
````

### Can come off: `msw-parse-multipart-data-jsdom-2555-2c2ff4`

- `mswjs/msw`, `src/core/utils/internal/parse-multipart-data.test.ts`, about https://github.com/jsdom/jsdom/issues/2555
- The bug is in `jsdom 28.0.0`, and gone in `jsdom 31.0.1`, which the project uses (read from pnpm-lock.yaml). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/10, merged, after SonarQube and the GitHub checks passed commit 1cb76b5
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/msw-parse-multipart-data-jsdom-2555-2c2ff4/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround note and its link to jsdom issue 2555 from `src/core/utils/internal/parse-multipart-data.test.ts`. It appeared once, and no imports or helpers were left unused.

The workaround was that the test only checked the uploaded file's name, because its contents couldn't be read. I made these changes:
- **Contents check:** I added `expect(await (parsed?.file as File).text()).toBe('file content')`. It awaits the result, so timing isn't an issue.
- **Name check:** I kept the existing file name check, since it is still useful.
- **Assertion count:** I raised `expect.assertions(3)` to `4` in the three tests that share this helper.

I haven't run any tests or type checks. A person should check:
- **The added check:** the file didn't show what the original contents check looked like, so this line is my reconstruction.
- **The parser:** `parse-multipart-data.ts` isn't in this folder. I assumed it returns `file` as a `File` containing exactly `file content`, with no trailing line break. The `as File` cast also depends on its return type.
- **The jsdom version:** make sure the jsdom that Vitest actually loads is the one with the `Blob.text()` fix. If it isn't, those three tests will fail with "text is not a function".
````

### Can come off: `coc-tsserver-completionitemprovid-typescript-36367-6915de`

- `neoclide/coc-tsserver`, `src/server/features/completionItemProvider.ts`, about https://github.com/microsoft/TypeScript/issues/36367
- The bug is in `typescript 3.7.5`, and gone in `typescript 6.0.3`, which the project uses (read from package.json). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/11, merged, after SonarQube and the GitHub checks passed commit 76ef601
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/coc-tsserver-completionitemprovid-typescript-36367-6915de/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the `#` workaround from `getTsTriggerCharacter` in `src/server/features/completionItemProvider.ts`. That was the special case that dropped `#` when the TS Server version was below 3.8.1, along with its comment linking to issue 36367, which appeared only once.

`#` is now passed straight to TS Server, like `.`, `/` and `<`. No imports or helpers became unused: `API` is still needed by the other version checks. There was also no check right after an action that needed a wait. I haven't run or type-checked anything.

**To check:**
- **Older TypeScript versions:** the removed check looked at the TS Server version at runtime. If users can point this extension at their own TypeScript older than 3.8.1, typing `#` there will hit the original bug again. Confirm that 3.8.1 or later is the minimum you support.
- **Possible leftover:** `API.v381` is no longer used in this file. It's defined in `../utils/api`, which isn't in this folder, so I couldn't tell whether anything else uses it.
````

### Can come off: `roblox-ts-transformpaths-typescript-40603-3f058c`

- `roblox-ts/roblox-ts`, `src/Project/transformers/builtin/transformPaths.ts`, about https://github.com/microsoft/TypeScript/issues/40603
- The bug is in `typescript 5.3.3`, and gone in `typescript 5.9.3`, which the project uses (read from package-lock.json). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/12, merged, after SonarQube and the GitHub checks passed commit d556ae6
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/roblox-ts-transformpaths-typescript-40603-3f058c/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround for import and export declarations in `src/Project/transformers/builtin/transformPaths.ts`. Nothing has been run: no tests, type check or formatter.

**Removed**
- The copied module specifier (`newNode`) and its `setSourceMapRange` / `setTextRange` calls. The new path literal now goes straight to `factory.updateImportDeclaration` / `factory.updateExportDeclaration`, as the file's other update calls already do.
- The workaround note, including the links to issues 40603 and 31446. It appeared only once. I kept the lines saying what the block handles.

No imports or helpers became unused, and there was no immediate result check that needed a wait.

**To check**
- **What counts as the workaround:** the note didn't say which lines it covered. The code already called the `factory.update…` functions, so I took the copied specifier and its position handling to be the workaround.
- **Import and export removal:** build a file with type-only imports and re-exports that use path aliases, such as `import { A } from "./a"; export { A } from "./a";`. They should no longer appear in the emitted JS.
- **Side-effect imports:** if any code relied on those imports staying in the output, they will now be dropped.
- **Source maps and comments:** the rewritten path no longer carries the original source position. Source map entries for these lines, and comments right next to the path, may change slightly.
- **Issue 31446:** I removed this link because it belonged to the same
````

### Can come off: `remotion-patch-eslint-eslint-3458-5fbebe`

- `remotion-dev/remotion`, `packages/eslint-config/src/patch-eslint.ts`, about https://github.com/eslint/eslint/issues/3458
- The bug is in `eslint 8.23.0`, and gone in `eslint 9.19.0`, which the project uses (read from bun.lock). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/13, merged, after SonarQube and the GitHub checks passed commit 54a0505
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/remotion-patch-eslint-eslint-3458-5fbebe/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the ESLint plugin-resolution workaround from `packages/eslint-config/src/patch-eslint.ts`. I couldn't run a syntax check, typecheck or lint because shell access is denied in this run.

**Removed**
- The override of `ConfigArrayFactory.prototype._loadPlugin` and `ModuleResolver.resolve`, for ESLint 6 and for 7 and later.
- Everything that only served it: the `@eslint/eslintrc` path lookups, `isInvalidImporterPath`, the "only tested with ESLint 6–9" error and the "Failed to patch ESLint" error.
- The note linking to issue 3458, which appeared once.

**Kept**
- **Version check:** the "Remotion 5 requires ESLint … or later" error isn't part of the workaround. It needs to find the running ESLint, so I replaced the three version-specific searches with one that looks for any calling module inside the `eslint` package.
- **Export:** `allowESLintShareableConfig` is still exported under the same name, because callers outside this folder may import it. It now only does the version check, so you may want to rename it.
- **Attribution:** the Rushstack source and licence header stays, since the remaining search code comes from there.

**Please check**
1. **Old-style configs:** as far as I know, ESLint fixed this through flat config (`eslint.config.js`), not for `.eslintrc`, even in versions 8 and 9. If this package still supports `extends` in `.eslintrc`, those users could see "Cannot find module 'eslint-plugin-…'" again. Test this with a strict or non-hoisted install, such as pn
````

### Can come off: `rushstack-patch-base-eslint-3458-4ed0f1`

- `microsoft/rushstack`, `eslint/eslint-patch/src/_patch-base.ts`, about https://github.com/eslint/eslint/issues/3458
- The bug is in `eslint 8.23.0`, and gone in `eslint 9.37.0`, which the project uses (read from the range ~9.37.0 in eslint/eslint-patch/package.json). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/14, merged, after SonarQube and the GitHub checks passed commit 9844ca7
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/rushstack-patch-base-eslint-3458-4ed0f1/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
The workaround itself is still in place: I only removed the header note from `eslint/eslint-patch/src/_patch-base.ts`. That note was the file's only link to issue 3458, and it included the `require("@rushstack/eslint-patch/modern-module-resolution")` instructions. No code changed.

**Why I left the code:** nothing in this file changes how ESLint resolves plugins. It finds the ESLint install, checks its version, and exports `eslintFolder`, `configArrayFactory`, `ModuleResolver`, `Naming`, `ESLINT_MAJOR_VERSION`, `eslintPackageVersion` and `isModuleResolutionError`. Every helper and import is still used by that code. This folder has no other files, so I couldn't see who imports those exports, and removing them could break those files.

**What a person should check:**
- **Where the workaround is:** the note points to `modern-module-resolution`. From what I remember of the rushstack repo, the override of ESLint's plugin loading is in `modern-module-resolution.ts` or a file it loads. Removing the workaround means changing it there.
- **Other uses of this file:** I also recall the custom config package names and bulk suppressions features using it. If so, it has to stay even after the workaround goes. If nothing imports it, delete the whole file.
- **Whether the fix covers your users:** this file accepts ESLint 6 to 9. Check that the fix applies to every version you support, and to legacy `.eslintrc` configs as well as flat config (`eslint.config.js`).

There was no check of a resu
````

### Can come off: `openclaude-proxy-axios-4531-a02e2a`

- `Twigpine/openclaude`, `src/utils/proxy.ts`, about https://github.com/axios/axios/issues/4531
- The bug is in `axios 1.11.0`, and gone in `axios 1.20.0`, which the project uses (read from package.json). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/15, merged, after SonarQube and the GitHub checks passed commit 5c5e587
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/openclaude-proxy-axios-4531-a02e2a/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround from `configureGlobalAgents()` in `src/utils/proxy.ts`: the `axios.defaults.proxy = false` line and the comment linking to issue 4531, which appeared only once. No imports or helpers became unused, and there was no result check that needed a wait. I haven't run anything, and axios isn't in this folder, so I couldn't check its code.

**Check before merging:** that line also stopped axios from reading the proxy environment variables itself. The request interceptor still attaches the file's own proxy agent, so both can now apply to the same request:

- **`http://` URLs through a proxy:** axios may point the request at the proxy while the agent also tunnels through it, so the request is proxied twice.
- **`https://` URLs through a proxy:** confirm that your axios version uses the supplied `HttpsProxyAgent` and doesn't add a second tunnel. Also check that custom CA, mTLS and `OPENCLAUDE_PROXY_RESOLVES_HOSTS` settings still work.
- **`NO_PROXY` hosts:** the interceptor removes the agent for these, but axios now applies its own `NO_PROXY` rules. If those differ from `shouldBypassProxy` (for example, `example.com` also covering `api.example.com`), a request meant to go direct could use the proxy.

If any of these fail, put `axios.defaults.proxy = false` back, with a comment saying that this file's agents handle proxying. The axios fix alone wouldn't make the line unnecessary in that case.

**Left in place:**
- **`axios.defaults.proxy = undefined`:** this rese
````

### Can come off: `spartacus-index-typescript-9532-592a11`

- `SAP/spartacus`, `tools/build-lib/augmented-types/index.ts`, about https://github.com/microsoft/TypeScript/issues/9532
- The bug is in `typescript 2.0.0`, and gone in `typescript 5.9.3`, which the project uses (read from tools/build-lib/package-lock.json). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/16, merged, after SonarQube and the GitHub checks passed commit 1970829
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/spartacus-index-typescript-9532-592a11/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround from `tools/build-lib/augmented-types/index.ts`. The builder now only runs the default ng-packagr builder and returns its result. I had no shell in this run, so nothing has been compiled, linted or tested.

**Removed**
- The post-build step that moved the marked type blocks from the public API `.d.ts` into the root typings file, with its three helper functions and the two `AUGMENTABLE_TYPES` delimiter constants.
- The "workaround" note, which held the file's only link to issue 9532. The link to issue 18877 went with it, as it described the same workaround.
- Everything only that step used: the `fs`, `glob`, `path`, `of`, `switchMap` and `logging` imports.

I kept the builder itself, since library build configs probably refer to it by name. The file had no check right after an action, so no waiting was needed.

**Please check**
- **Issue 18877:** the old note gave this as a second reason for the workaround, and you only said that 9532 is fixed. Make sure your TypeScript version covers it too.
- **Library consumers:** the published typings now keep these types in the public API `.d.ts`. Anyone who augments them through the package root needs a TypeScript version with the fix, not just this project. Build one library and try a `declare module` augmentation against it.
- **Leftover markers:** any `/** AUGMENTABLE_TYPES_START */` and `/** AUGMENTABLE_TYPES_END */` comments in library sources no longer do anything. Only this one file was in the folder, so I
````

### Can come off: `vscode-css-languages-cssnodes-typescript-12083-5269d1`

- `microsoft/vscode-css-languageservice`, `src/parser/cssNodes.ts`, about https://github.com/Microsoft/TypeScript/issues/12083
- The bug is in `typescript 2.3.0`, and gone in `typescript 6.0.3`, which the project uses (read from package-lock.json). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/17, merged, after SonarQube and the GitHub checks passed commit 43c1a79
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/vscode-css-languages-cssnodes-typescript-12083-5269d1/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround for TypeScript issue 12083 from `src/parser/cssNodes.ts`. It was in four places, each a dummy private field with its comment:

- `_nodeList` in `Nodelist`
- `_selector` in `Selector`
- `_simpleSelector` in `SimpleSelector`
- `_expression` in `Expression`

A search of the file finds no remaining link to that issue and no other use of those fields. No imports or helpers became unused, and nothing here needed a wait, since these were type-only declarations.

I left the similar workarounds in `Declarations`, `HexColorValue` and `Interpolation` (commented out) alone, because they link to a different issue, 18276.

**To check:**
- **Type-check the whole project.** I couldn't run a compiler or tests here. Without the private fields, `Nodelist`, `Selector`, `SimpleSelector` and `Expression` have the same structure as `Node` or as each other. Look for "Property does not exist on type 'never'" errors near `instanceof` checks on these classes, including in other files. In this file, the one to look at is the `while (result instanceof Nodelist)` loop in `Node.getParent()`.
- **Looser typing.** TypeScript will now accept a plain `Node` where one of these four classes is expected, so it will no longer catch that kind of mix-up.
- **Compiled output.** If the project compiles with `useDefineForClassFields` (the default for ES2022 and later targets), those fields existed at runtime as `undefined` properties and are now gone. This should only matter to code that lists 
````

### Can come off: `deepl-node-client-axios-907-5035c0`

- `DeepL/deepl-node`, `src/client.ts`, about https://github.com/axios/axios/issues/907
- The bug is in `axios 0.19.0`, and gone in `axios 1.20.0`, which the project uses (read from package-lock.json). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/18, merged, after SonarQube and the GitHub checks passed commit 23a29b4
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/deepl-node-client-axios-907-5035c0/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround from `src/client.ts`. It was the `if (axiosRequestConfig.responseType === 'text')` block in `HttpClient.sendAxiosRequest`, which turned parsed response objects back into strings with `JSON.stringify`, along with its comment linking to the axios issue. That was the only link to the issue in the file.

`response.data` is now returned as axios delivers it. No imports or helpers became unused, and no waiting was needed because the code already awaits the response.

**Not run:** shell access was denied, so I did no type check or syntax check. I only re-read the edited section.

**For a person to check:**
- **axios version:** this folder has no `package.json` or lockfile, so I couldn't confirm that the installed axios has the fix. Without it, text requests that get JSON back would return objects instead of strings.
- **Exact text:** callers now get the server's original text, including its whitespace and number formatting, rather than a re-serialized copy. This only matters if a test or caller compares the exact string.
````

### Can come off: `ros-typescript-client-typescript-eslint-10632-d2589b`

- `foxglove/ros-typescript`, `packages/xmlrpc/examples/client.ts`, about https://github.com/typescript-eslint/typescript-eslint/issues/10632
- The bug is in `@typescript-eslint/eslint-plugin 8.20.0`, and gone in `@typescript-eslint/eslint-plugin 8.38.0`, which the project uses (read from yarn.lock (the only version there, no package.json asks for it)). Three runs each.
- Tested together with `@typescript-eslint/parser 8.38.0` (read from yarn.lock (the only version there, no package.json asks for it)), `eslint 9.33.0` (read from yarn.lock), `typescript 5.8.3` (read from yarn.lock)
- Pull request: https://github.com/phoenix-2203/castoff/pull/19, merged, after SonarQube and the GitHub checks passed commit 03e3af8
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/ros-typescript-client-typescript-eslint-10632-d2589b/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround in `packages/xmlrpc/examples/client.ts`. The comment linking to issue 10632 is gone, and so is the `as string` cast that hid the recursive type from the lint rule. The line is now:

```ts
console.log(`sum(${a}, ${b}) -> ${String(res)}`);
```

The note appeared only once, and no imports or helpers became unused. The cast was type-only, so the example behaves the same at runtime.

I didn't run ESLint or a type check, because the folder contains only this one file, with no config or dependencies.

To check:
- **Run ESLint on this file with the project's config.** It should no longer crash. However, `no-base-to-string` could now report a normal error on `String(res)`, because an XML-RPC result can be a struct, which would print as `[object Object]`. If it does, that is a real finding rather than the old bug, and narrowing the type or using `JSON.stringify(res)` would address it.
- **Confirm I was right to keep `String(...)`.** I assumed only the cast was the workaround. If the original code was plain `${res}`, `String()` could go too, though `restrict-template-expressions` may then complain if it is enabled.
````

### Can come off: `ros-typescript-mockxmlrpc-typescript-eslint-10632-b698a6`

- `foxglove/ros-typescript`, `packages/ros1/src/mock/MockXmlRpc.ts`, about https://github.com/typescript-eslint/typescript-eslint/issues/10632
- The bug is in `@typescript-eslint/eslint-plugin 8.20.0`, and gone in `@typescript-eslint/eslint-plugin 8.38.0`, which the project uses (read from yarn.lock (the only version there, no package.json asks for it)). Three runs each.
- Tested together with `@typescript-eslint/parser 8.38.0` (read from yarn.lock (the only version there, no package.json asks for it)), `eslint 9.33.0` (read from yarn.lock), `typescript 5.8.3` (read from yarn.lock)
- Pull request: https://github.com/phoenix-2203/castoff/pull/20, merged, after SonarQube and the GitHub checks passed commit 6cfd8de
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/ros-typescript-mockxmlrpc-typescript-eslint-10632-b698a6/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
In `packages/ros1/src/mock/MockXmlRpc.ts`, I removed the workaround from the `lookupNode` case:

- **Comment:** the one linking to issue 10632 is gone. It was the only mention of the issue in the file.
- **Cast:** `${nodeName as string}` is now `${nodeName}`. The cast was only there at the type level, so the message at runtime is the same.

No imports or helpers became unused. `serviceName as string` in `lookupService` stays, because `Set<string>.has` needs it. There is no check of a delayed result here, so no waiting was needed.

**To check:** I haven't run lint, type checking or tests; this folder has no lint config or dependencies. Please run ESLint on this file. `nodeName` is an `XmlRpcValue`, which may include objects and arrays. Even without the crash, `no-base-to-string` or `restrict-template-expressions` could still report `${nodeName}` as an ordinary lint error, depending on your config. If so, the value needs narrowing or a cast for that reason, separate from this bug.
````

### Can come off: `ros-typescript-rosxmlrpcclient-typescript-eslint-10632-b7d8f9`

- `foxglove/ros-typescript`, `packages/ros1/src/RosXmlRpcClient.ts`, about https://github.com/typescript-eslint/typescript-eslint/issues/10632
- The bug is in `@typescript-eslint/eslint-plugin 8.20.0`, and gone in `@typescript-eslint/eslint-plugin 8.38.0`, which the project uses (read from yarn.lock (the only version there, no package.json asks for it)). Three runs each.
- Tested together with `@typescript-eslint/parser 8.38.0` (read from yarn.lock (the only version there, no package.json asks for it)), `eslint 9.33.0` (read from yarn.lock), `typescript 5.8.3` (read from yarn.lock)
- Pull request: https://github.com/phoenix-2203/castoff/pull/21, merged, after SonarQube and the GitHub checks passed commit 1d34cc4
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/ros-typescript-rosxmlrpcclient-typescript-eslint-10632-b7d8f9/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround from both places in `packages/ros1/src/RosXmlRpcClient.ts`, in `_methodCall` and `_multiMethodCall`:

- **Comments:** I deleted both comments linking to typescript-eslint issue 10632.
- **Casts:** I dropped the `as string` casts on `code` and `msg` in the two "Invalid code/msg" error messages, which now use `${code}` and `${msg}` directly. The casts had no effect at runtime, so the messages are the same as before.

No imports or helpers became unused, and there was no result check that needed a wait.

**To check:** run ESLint on this file. I couldn't lint, typecheck or test here, because the folder contains only this one file. The upstream fix stops the crash, but `no-base-to-string` could still report an ordinary lint error on these two lines. `XmlRpcValue` may include object types that would print as `[object Object]`. `restrict-template-expressions` could do the same if your config enables it.
````

### Can come off: `requirements-js-validationtarget-typescript-eslint-9882-857c2b`

- `cowwoc/requirements.js`, `src/internal/util/ValidationTarget.mts`, about https://github.com/typescript-eslint/typescript-eslint/issues/9882
- The bug is in `@typescript-eslint/eslint-plugin 8.7.0`, and gone in `@typescript-eslint/eslint-plugin 8.41.0`, which the project uses (read from pnpm-lock.yaml (the only version there, no package.json asks for it)). Three runs each.
- Tested together with `@typescript-eslint/parser 8.41.0` (read from pnpm-lock.yaml (the only version there, no package.json asks for it)), `eslint 9.34.0` (read from pnpm-lock.yaml), `typescript 5.9.2` (read from pnpm-lock.yaml)
- Pull request: https://github.com/phoenix-2203/castoff/pull/22, merged, after SonarQube and the GitHub checks passed commit 2ba5c65
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/requirements-js-validationtarget-typescript-eslint-9882-857c2b/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
In `src/internal/util/ValidationTarget.mts` I removed the workaround for issue 9882 in `orThrow()`:

- **Comment:** I deleted the `WORKAROUND` comment, the only place in the file that linked to the issue.
- **Signature:** I restored the generic one. `orThrow(errorSupplier: () => Error): T` is now `orThrow<U extends Error>(errorSupplier: () => U): T`.

No imports or helpers became unused, and there was no result check that needed a wait. Runtime behaviour is unchanged, since only types and a comment changed.

**For a person to check:**
- **The signature is inferred.** I had no git history to compare with. I based it on the method's doc comment, which still describes `@typeParam U - the type of error to throw` and `@throws U`, and on the bug being about `U extends Error`.
- **Lint and type-check have not been run.** The folder has only `src/`, with no package or ESLint config. Run ESLint to confirm that `only-throw-error` no longer warns on `throw errorSupplier()`.
- **Another rule may warn.** `U` appears only once in the signature, so `@typescript-eslint/no-unnecessary-type-parameters` may flag it if your config enables that rule.
````

### Can come off: `spherov2-js-index-typescript-5711-3ab02f`

- `igbopie/spherov2.js`, `lib/src/commands/index.ts`, about https://github.com/Microsoft/TypeScript/issues/5711
- The bug is in `typescript 1.7.3`, and gone in `typescript 4.2.2`, which the project uses (read from yarn.lock). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/23, merged, after SonarQube and the GitHub checks passed commit 5541e20
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/spherov2-js-index-typescript-5711-3ab02f/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround from `lib/src/commands/index.ts`:

- The `WORKAROUND` comment linking to issue 5711, which appeared only once.
- The exported dummy interface `IReExport`.
- The `DriveFlag` and `Stance` imports, which only that interface used.

The runtime code is unchanged, and there were no result checks that needed a wait.

I haven't compiled anything, because this folder contains only that one file. A person should check:

- **Declaration build:** run the project's `tsc` build with declaration output on and confirm TS4023 doesn't come back for `factory`. Its return type is inferred, so the compiler now has to reference `DriveFlag` and `Stance` itself.
- **Other uses of `IReExport`:** it was exported, so confirm nothing else in the project, or any outside user of the package, imports it.
````

### Can come off: `spherov2-js-core-typescript-5711-b7c4b9`

- `igbopie/spherov2.js`, `lib/src/toys/core.ts`, about https://github.com/Microsoft/TypeScript/issues/5711
- The bug is in `typescript 1.7.3`, and gone in `typescript 4.2.2`, which the project uses (read from yarn.lock). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/24, merged, after SonarQube and the GitHub checks passed commit c83216b
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/spherov2-js-core-typescript-5711-b7c4b9/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround for TypeScript issue 5711 from `lib/src/toys/core.ts`. I haven't compiled it or run any tests, because this folder contains only that one file.

**Removed**
- The `IReExport` interface and the comment linking to the issue, which appeared only once.
- The `DriveFlag` and `Stance` imports, which only that interface used.

There was no result check to make wait, since the workaround was only a type declaration.

**Please check**
- **Other uses of `IReExport`:** it was exported, so search the rest of the project for it. Code outside this package could also have imported it.
- **Declaration output:** run the real build with `declaration` on and confirm there is no TS4023 error. The exported `commandsType` is the one to watch, because its inferred type probably refers to `DriveFlag` and `Stance`.

I left the separate "TS workaround until 2.8" comment and its `commandsType` and `decodeType` constants alone, as they work around a different limitation (`ReturnType`).
````

### Can come off: `report-designer-index-typescript-41468-e3feca`

- `datahu-cn/report-designer`, `desktop/src/main/index.ts`, about https://github.com/microsoft/TypeScript/issues/41468
- The bug is in `typescript 4.1.5`, and gone in `typescript 4.9.5`, which the project uses (read from the range ^4.1.3 in desktop/package.json). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/25, merged, after SonarQube and the GitHub checks passed commit bee2a94
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/report-designer-index-typescript-41468-e3feca/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround from `desktop/src/main/index.ts`: the local `const env = import.meta.env` and its comment linking to the TypeScript issue. It appeared only once in the file.

- **Restored code:** everything that used `env` now reads `import.meta.env` directly. That covers the startup log, the development and test mode checks, and `VITE_DEV_SERVER_URL`.
- **Commented-out code:** I also updated the disabled `// if (env.MODE !== 'development') {` line near the auto-update code, so it doesn't refer to a variable that no longer exists.
- **Nothing else to clean up:** no imports or helpers became unused, and no result checks needed a wait.

I haven't run a type check, build or tests.

**To check:**
- **Type check:** run it with the project's TypeScript version. `import.meta.env.VITE_DEV_SERVER_URL` is passed to `loadURL` through the `URL` constant, so it depends most on the narrowing fix if that variable is typed as optional.
- **Build:** confirm the main-process build still replaces `import.meta.env.MODE` and `import.meta.env.VITE_DEV_SERVER_URL` correctly, now that they are read directly.
````

### Can come off: `jsonschema-editor-re-jsonschemaeditor-typ-typescript-3496-b79e66`

- `Optum/jsonschema-editor-react`, `src/JsonSchemaEditor.types.ts`, about https://github.com/Microsoft/TypeScript/issues/3496
- The bug is in `typescript 1.6.2`, and gone in `typescript 3.9.9`, which the project uses (read from package-lock.json). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/26, merged, after SonarQube and the GitHub checks passed commit 544786a
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/jsonschema-editor-re-jsonschemaeditor-typ-typescript-3496-b79e66/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround from `src/JsonSchemaEditor.types.ts`. I couldn't type-check the result, because shell commands are blocked in this run.

**What changed**
- The helper interface `JSONSchema7Array extends Array<JSONSchema7Type>` is now a direct recursive alias: `export type JSONSchema7Array = JSONSchema7Type[];`.
- Both "Workaround for infinite type recursion" comments are gone, including the one that linked to issue 3496.

**What I kept**
- `JSONSchema7Array` is still exported under the same name, in case files I can't see import it.
- `JSONSchema7Object` is still an interface. The fixed bug only affected arrays, so I removed just its comment.

No imports became unused, and nothing in this file needed a wait.

**What to check**
- Run `tsc` on the full project. Recursive array aliases need TypeScript 3.7 or later. Any other tool that parses these types, such as a linter or declaration bundler, needs to support them too.
- If this package publishes its types, people using it will also need TypeScript 3.7 or later.
- Look for any code elsewhere that adds to `JSONSchema7Array` by declaring the interface again. That works with an interface but not with a type alias. Only this one file was in the folder, so I couldn't check.

No check can run here: `shell` is denied for this run, so I couldn't start `tsc`, and none of my other tools can type-check. The folder also has no `package.json`, `tsconfig.json` or installed dependencies, so the `@hookstate/core` import wouldn't reso
````

### Can come off: `atlaspack-compilerhost-typescript-39547-0c911c`

- `atlassian-labs/atlaspack`, `packages/utils/ts-utils/src/CompilerHost.ts`, about https://github.com/microsoft/TypeScript/issues/39547
- The bug is in `typescript 4.1.3`, and gone in `typescript 5.8.3`, which the project uses (read from yarn.lock). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/27, merged, after SonarQube and the GitHub checks passed commit 486ef9e
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/atlaspack-compilerhost-typescript-39547-0c911c/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround from `packages/utils/ts-utils/src/CompilerHost.ts`. No tests, typecheck or lint were run; I only checked the edited file by reading it.

**Removed**
- The `redirectTypes` map and the only comment linking to TypeScript issue 39547.
- The `readFile` override that faked a missing `types` file in `package.json`, along with its verbose log message.
- The `fileExists` override. Both methods now come from `FSHost`.
- The redirect branch in `getSourceFile`, which now just reads the file and creates the source file.
- The unused `PackageJSON` import.

This file has no check made right after an action, so no wait was needed.

**Please check**
- **`logger` is now unused in this class.** I kept the field and the constructor parameter because callers outside this file probably pass it, and I couldn't see them here. If nothing else uses it, remove it together with the callers' argument.
- **Packages whose `types` file isn't built yet.** The workaround also pointed TypeScript at the package's `source` file. TypeScript now has to resolve these packages itself. Run the TypeScript declaration tests that cover monorepo packages, and confirm that the output keeps `import { B } from "b"` and that no "cannot find module" errors appear.
- **The installed TypeScript version.** Make sure every version this package can run with includes the fix, including any allowed by a peer dependency range.
````

### Can come off: `apps-helpers-typescript-44373-f2c265`

- `centrifuge/apps`, `centrifuge-app/src/utils/helpers.ts`, about https://github.com/microsoft/TypeScript/issues/44373
- The bug is in `typescript 5.0.4`, and gone in `typescript 5.3.3`, which the project uses (read from yarn.lock). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/28, SonarQube failed it (new\_duplicated\_lines\_density is 15.9, the limit is 3), and the repair did not work: tirion exited 1: non-interactive prompt requested permission; this permission needs an explicit non-interactive choice; --prompt-permission-mode allow-and-record allows this request once and records it, --prompt-permission-mode auto-approve-ask allows each request once without saving rules, and a matching PermissionRequest hook can answer the request
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/apps-helpers-typescript-44373-f2c265/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the exported `find` helper from `centrifuge-app/src/utils/helpers.ts`, along with the comment that linked to the TypeScript issue. The link appeared only there. `looksLike` and `isPrimitive` are unchanged, and nothing in this file needed a wait.

**To check:**
- **Callers of `find`:** `helpers.ts` is the only file in this folder, so I couldn't see whether anything else in the project imports `find`. Search the full repo for imports of it from `utils/helpers`. Any that exist will now fail to compile, and each `find(arr, predicate)` should become `arr.find(predicate)`.
- **Optional arrays:** if a caller passes a value that may be undefined, it needs `arr?.find(...)` or a guard.
- **Type check:** I ran no type check or tests. Run `tsc` on the full project with the upgraded TypeScript version.
````

### Can come off: `t2-storagemanager-typescript-7294-e4d754`

- `Cryptonomic/T2`, `src/renderer/beacon/core/managers/StorageManager.ts`, about https://github.com/Microsoft/TypeScript/issues/7294
- The bug is in `typescript 3.2.2`, and gone in `typescript 4.9.5`, which the project uses (read from package-lock.json). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/29, merged, after SonarQube and the GitHub checks passed commit a653d30
- No patch. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
no patch: Tirion changed nothing. It said: I removed nothing: `StorageManager.ts` is unchanged, because taking the workaround out would almost certainly break the build. This comes from reading the types, not from a compile, since shell access is blocked in this run.

**Why the fix doesn't cover this file**

The TypeScript fix handles calls on a plain union such as `A[] | B[]`. Here the value is `StorageKeyReturnType[T]`, where `T` is a generic parameter of the class. The method signatures use `ArrayElem<StorageKeyReturnType[T]>`, which TypeScript can't work out inside the class. Without `fixArrayType`:

- **`entities.push(element)`** fails. On a union of arrays, `push` only accepts a value that fits every member type at once, and `element` fits just one.
- **`predicate(entities[i])`** fails. The array element can't be assigned to the unresolved `ArrayElem<...>` type.
- **`find`, `some` and `filter`**: passing `predicate` to `find` or `some`, or calling it inside `filter`, fails for the same reason, at least in strict mode. Calling these methods on unions of arrays also generally needs TypeScript 5.2 or later, not just the original fix.

The only ways I found around this are new `any` casts, which would be the same workaround in another form, or a wider change to the types. I kept the comment and its links because they explain why the helper is there.

**What a person should check**

- **Confirm it:** replace each `fixArrayType(entities)` with `entities`, delete the helper an
````

### Can come off: `whatsplaying-setuptests-jest-dom-427-5f7160`

- `gloaysa/whatsplaying`, `src/setupTests.ts`, about https://github.com/testing-library/jest-dom/issues/427
- The bug is in `@testing-library/jest-dom 5.17.0`, and gone in `@testing-library/jest-dom 6.4.2`, which the project uses (read from package-lock.json). Three runs each.
- Tested together with `vitest 1.4.0` (read from package-lock.json), `typescript 5.4.3` (read from package-lock.json)
- Pull request: https://github.com/phoenix-2203/castoff/pull/30, merged, after SonarQube and the GitHub checks passed commit ad1f702
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/whatsplaying-setuptests-jest-dom-427-5f7160/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the comment `// workaround: https://github.com/testing-library/jest-dom/issues/427#issuecomment-1110985202` from `src/setupTests.ts`. It was the only link to that issue in the file.

That comment was all there was to remove. The line below it, `import "@testing-library/jest-dom";`, is the library's normal setup import and adds the custom assertions, so I kept it. I also kept the two comment lines describing it. The other imports are all still used, and nothing in the file checks a result right after an action, so no waiting was needed.

I couldn't run anything here, including a type check.

**For a person to check:**
- **Workaround code elsewhere:** the real workaround may be outside this file, for example `skipLibCheck` or a `types` list in `tsconfig.json`, or a package override or patch for `@types/jest`. This folder only contains `src/`, so I couldn't look.
- **Type check:** run it with the current jest-dom version and confirm the TS6200 errors are gone and matchers like `toBeInTheDocument()` still have types. If those types are missing, jest-dom 6 and later has a Vitest-specific import, `@testing-library/jest-dom/vitest`. I didn't switch to it because I couldn't confirm your installed version.
````

### Can come off: `mudita-center-use-app-navigate-react-router-7634-6927d1`

- `mudita/mudita-center`, `libs/app-routing/utils/src/lib/use-app-navigate.ts`, about https://github.com/remix-run/react-router/issues/7634
- The bug is in `react-router 6.10.0`, and gone in `react-router 7.18.5`, which the project uses (read from package.json). Three runs each.
- Tested together with `react 19.3.1` (read from package-lock.json), `react-dom 19.3.1` (read from package.json), `jsdom 29.1.1` (read from package-lock.json)
- Pull request: https://github.com/phoenix-2203/castoff/pull/31, merged, after SonarQube and the GitHub checks passed commit 69b61b2
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/mudita-center-use-app-navigate-react-router-7634-6927d1/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround from `libs/app-routing/utils/src/lib/use-app-navigate.ts`. `useAppNavigate` now just returns `useNavigate()`.

**Removed**
- The `useRef` wrapper that kept the first `navigate` function.
- The `react-hooks/refs` ESLint disable comment and the `useRef` import, which nothing uses any more.
- The workaround comment and its link to issue 7634, which appeared once in this file.

I kept the `useAppNavigate` export because other code may import it. This folder contains only this one file, so I couldn't see its callers. Nothing in the file checks a result right after navigating, so no waiting was needed.

**To check** (I ran no tests, type check or lint)
- **Router type:** as far as I know, `useNavigate` returns a stable function only under a data router (such as `createHashRouter` or `createBrowserRouter` with `RouterProvider`). Under plain `<HashRouter>` or `<BrowserRouter>`, it may still change and re-render on navigation. Confirm which one the app uses, and that the installed `react-router` version has the fix.
- **Effects and callbacks:** if `navigate` does change, any `useEffect` or `useCallback` that lists it as a dependency will run again. Look for repeated effects or redirects after navigating.
- **Relative paths:** the old code kept the `navigate` from the first render. Calls like `navigate("..")` or `navigate("child")` may now resolve against the current route instead, so check any callers that use them.
````

### Can come off: `perfcompare-loader-react-router-11864-a6a569`

- `mozilla/perfcompare`, `src/components/CompareResults/loader.ts`, about https://github.com/remix-run/react-router/issues/11864
- The bug is in `react-router 6.26.0`, and gone in `react-router 8.5.3`, which the project uses (read from package-lock.json). Three runs each.
- Tested together with `react 19.3.1` (read from package-lock.json), `react-dom 19.3.1` (read from package-lock.json), `jsdom 26.1.0` (read from package-lock.json (the only version there, no package.json asks for it))
- Pull request: https://github.com/phoenix-2203/castoff/pull/32, merged, after SonarQube and the GitHub checks passed commit 4a57ae6
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/perfcompare-loader-react-router-11864-a6a569/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround from `src/components/CompareResults/loader.ts`, but **code in other files that uses `generation` will break until it's updated too**.

**Removed**
- The `generationCounter` variable and its comment, which held the file's only link to issue 11864.
- The `generation` field, from both the object `getComparisonInformation` returns and the `DeferredLoaderData` type (exported as `LoaderReturnValue`).

No imports or helpers became unused. The file has no checks that run right after an action, so nothing needed a wait.

**Please check**
- **Leftover uses of `generation`:** the comment said components use this value in keys, but this folder contains only `loader.ts`, so I couldn't see them. Search the full project for `generation`, including tests, mocks and snapshots. Any remaining use will fail type checking, and a key built from it will be `undefined`, so it won't change when new data loads.
- **Replacing those keys:** if a component relied on the key to reset its state on each load, make sure it still resets when the results change. If it still needs a key, the `results` promise won't work directly because a key must be a string or number.

I haven't run a type check, lint or tests.
````

### Can come off: `webapp-setuptests-jsdom-2524-cf1128`

- `diablo4dad/webapp`, `src/setupTests.ts`, about https://github.com/jsdom/jsdom/issues/2524
- The bug is in `jsdom 27.3.0`, and gone in `jsdom 29.1.1`, which the project uses (read from package-lock.json). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/33, merged, after SonarQube and the GitHub checks passed commit 3b6d915
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/webapp-setuptests-jsdom-2524-cf1128/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the whole workaround from `src/setupTests.ts`:

- the three-line comment, including the link to jsdom issue 2524
- the `TextDecoder`/`TextEncoder` import from `node:util`
- both `globalThis` assignments, along with the `// @ts-ignore` that covered one of them

Only the header comment and the `@testing-library/jest-dom/vitest` import are left. The file never checks a result right after an action, so nothing needed to wait.

I haven't run or type-checked anything: shell access was blocked in this run.

**To check:**
- **jsdom version:** there is no `package.json` or lockfile in this folder, so I couldn't confirm which version you use. Make sure the installed jsdom, not just the declared range, includes the fix.
- **Test suite:** run it in full, and watch any tests that encode or decode text, directly or through a dependency. They now use the environment's own `TextEncoder` and `TextDecoder` instead of the ones from `node:util`. Look for `TextDecoder is not defined` errors or failing `instanceof Uint8Array` checks.
````

### Can come off: `beam-web-setuptests-jest-15747-d47c92`

- `bsc-oss/beam-web`, `apps/web/test/setupTests.ts`, about https://github.com/jestjs/jest/issues/15747
- The bug is in `jest 30.2.0`, and gone in `jest 30.4.2`, which the project uses (read from pnpm-lock.yaml). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/34, merged, after SonarQube and the GitHub checks passed commit 800f7f9
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/beam-web-setuptests-jest-15747-d47c92/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround from `apps/web/test/setupTests.ts` and changed nothing else. I haven't run any tests, type checks or linting.

**Removed**
- The `if (env["GITHUB_ACTIONS"] !== undefined)` block. Its `beforeEach` started rageshake log capture, and its `afterEach` wrote the logs to stderr.
- The comment above it, which held the file's only link to the Jest issue.
- The `env` and `rageshake` imports, which nothing else in the file used.

This file had no skipped tests to restore, and no immediate result checks that needed a wait.

**To check**
- **CI output:** on GitHub Actions, confirm that a failing test which logs to the console now shows those logs. This relies on the installed Jest having the fix, and I couldn't confirm the version because the folder contains no package manifest or lockfile that I could see.
- **Tests relying on rageshake:** on CI, the workaround set up `global.mx_rage_logger` before every test, and this file also loaded the rageshake module for every test. A test that relied on either without setting it up itself could now fail. Local runs never had the per-test setup, so only the module import changes there.
````

### Can come off: `jc-website-jest-config-jest-9771-2ebb59`

- `JCofman/jc-website`, `jest.config.ts`, about https://github.com/facebook/jest/issues/9771
- The bug is in `jest-resolve 27.5.1`, and gone in `jest-resolve 28.1.0`, which the project uses (read from package-lock.json (the only version there, no package.json asks for it)). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/35, merged, after SonarQube and the GitHub checks passed commit ea33208
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/jc-website-jest-config-jest-9771-2ebb59/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround from `jest.config.ts`: the three `moduleNameMapper` entries that pointed `gatsby-page-utils/*`, `gatsby-core-utils/*` and `gatsby-plugin-utils/*` at their `dist/` folders. Their comments linking to issue 9771 went with them. The stylesheet and file mocks are unchanged, and there were no imports, helpers or timing-dependent checks to deal with.

I haven't tested the change. Shell commands are blocked in this run, so I couldn't even do a syntax check.

Please check:
- **Package exports:** these imports now depend on each installed package's own `exports` field. Make sure all three Gatsby packages are on versions that map the subpaths you use. `gatsby-plugin-utils` matters most, because its old entry also fell back to a path outside `dist/`.
- **`jest.mock` calls:** any `jest.mock` or `require` call that uses one of these subpaths now resolves through `exports` too. A subpath the package doesn't export will fail with a "not exported" or "Cannot find module" error.
- **`testURL`:** the config still sets this, but Jest 28, the release that added `exports` support, removed it in favour of `testEnvironmentOptions: { url: ... }`. I left it alone as outside this request, but it probably needs migrating.
````

### Can come off: `eslint-config-ghu-jest-resolver-jest-9771-b5bc4b`

- `goransh/eslint-config-ghu`, `tests/jest-resolver.ts`, about https://github.com/facebook/jest/issues/9771
- The bug is in `jest-resolve 27.5.1`, and gone in `jest-resolve 29.6.4`, which the project uses (read from package-lock.json (the only version there, no package.json asks for it)). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/36, merged, after SonarQube and the GitHub checks passed commit e4025ad
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/eslint-config-ghu-jest-resolver-jest-9771-b5bc4b/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround from `tests/jest-resolver.ts`. The file now passes every request straight to Jest's default resolver. I haven't run anything on it, not even a syntax check, because shell access was denied.

**Removed**
- The comment linking to issue 9771, which appeared only once.
- The custom `enhanced-resolve` resolver, with its hard-coded `conditionNames` and `extensions`.
- The special case for `fs`, `http` and `path`, since everything now goes to the default resolver.

The file doesn't check any results right after an action, so no waiting was needed.

**Please check**
- **Delete the file:** the workaround was all this file did, so it's no longer needed. I kept it because a Jest config outside this folder probably has a `resolver` setting pointing to it, and deleting it would break that. If so, remove the setting and the file together.
- **File extensions:** Jest now uses `moduleFileExtensions` from its config instead of the hard-coded `.js`, `.json`, `.node`, `.ts`, `.tsx`. This matters only if the project overrides that setting.
- **Export conditions:** Jest now picks these from the test environment. For example, jsdom uses `browser` instead of `node`, so some packages may resolve to a different file. If so, set `testEnvironmentOptions.customExportConditions`.
- **Unused dependency:** `enhanced-resolve` can come out of `package.json` if nothing else uses it.
````

### Can come off: `example-repo-zip0-formatutils-babel-8741-e1ea1f`

- `yarnpkg/example-repo-zip0`, `packages/yarnpkg-core/sources/formatUtils.ts`, about https://github.com/babel/babel/issues/8741
- The bug is in `@babel/plugin-transform-typescript 7.14.6`, and gone in `@babel/plugin-transform-typescript 7.18.10`, which the project uses (read from yarn.lock (the only version there, no package.json asks for it)). Three runs each.
- Tested together with `@babel/core 7.19.1` (read from yarn.lock)
- Pull request: https://github.com/phoenix-2203/castoff/pull/37, SonarQube failed it (new\_security\_rating is 4, the limit is 1; probes/example-repo-zip0-formatutils-babel-8741-e1ea1f/probe.mjs:20 javascript:S1523: Make sure that this dynamic injection or execution of code is safe.), also after one repair
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/example-repo-zip0-formatutils-babel-8741-e1ea1f/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the workaround in `packages/yarnpkg-core/sources/formatUtils.ts`, but nothing has been compiled or type-checked. The shell is blocked in this run, and only this one file is in the folder.

**What I removed**
- The `Type` object (`{…} as const`) and its companion `export type Type = keyof typeof Type`. They are now a single `export const enum Type { … }` with the same members and string values.
- The whole note above it, including the Babel link and the TypeScript link. The Babel link appeared only once in the file.

No imports or helpers became unused, and there was no result check that needed to wait.

**What to check**
- **TypeScript bug:** the note also gave [TypeScript #35329](https://github.com/microsoft/TypeScript/issues/35329) as a reason, and you only told me the Babel bug is fixed. I read the note as saying `const enum` was the preferred form and only Babel ruled it out. Run a full type-check to confirm, especially on `transforms`, `Source<T>`, `pretty` and `json`.
- **Other code that uses `Type`:** these uses worked with the object but fail type-checking with a `const enum`:
  - passing a plain string such as `'CODE'` where a `Type` is required
  - using `Type` as a value, for example `Object.keys(formatUtils.Type)` or `Type[someVariable]`
  - `keyof typeof formatUtils.Type`
- **Build output:** make sure every build path, including any bundler, uses a version that supports `const enum`, and that `formatUtils.Type` still exists at runtime for plugins. `tsc`
````

### Can come off: `post-feed-reader-fetchfeedpostlist-axios-907-906da5`

- `Guichaguri/post-feed-reader`, `src/feed/fetchFeedPostList.ts`, about https://github.com/axios/axios/issues/907
- The bug is in `axios 0.19.0`, and gone in `axios 1.15.2`, which the project uses (read from package-lock.json). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/38, merged, after SonarQube and the GitHub checks passed commit c37199b
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/post-feed-reader-fetchfeedpostlist-axios-907-906da5/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the `transformResponse: data => data` line and its comment linking to axios issue 907 from `src/feed/fetchFeedPostList.ts`. That was the only place it appeared. The request still uses `responseType: 'text'`, no imports or helpers were left unused, and nothing in the file needed a wait added.

I haven't run any tests or a type check.

**To check:**
- **Installed axios version:** there is no `package.json` or lockfile in this folder, so I relied on your statement that the version in use has the fix. A quick test is to fetch a JSON feed (`application/feed+json`) and confirm `parseRawFeed` still receives a raw string.
- **Custom axios instances:** `axios` is passed in by the caller. The removed line also overrode any `transformResponse` set on that instance, so a custom one would now apply to feed requests.
````

### Can come off: `post-feed-reader-discoverfeedsfromurl-axios-907-49a099`

- `Guichaguri/post-feed-reader`, `src/feed/discoverFeedsFromUrls.ts`, about https://github.com/axios/axios/issues/907
- The bug is in `axios 0.19.0`, and gone in `axios 1.15.2`, which the project uses (read from package-lock.json). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/39, merged, after SonarQube and the GitHub checks passed commit 6bf0b78
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/post-feed-reader-discoverfeedsfromurl-axios-907-49a099/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
In `src/feed/discoverFeedsFromUrls.ts`, I removed the line `transformResponse: data => data` and its comment linking to axios issue 907. That was the only place the workaround appeared. `responseType: 'text'` stays, so axios should now return the raw string itself. No imports or helpers became unused, and nothing here needed a wait, since the request is already awaited.

I ran no tests or type check.

**To check:**
- **Installed axios version:** this folder has no `package.json` or lockfile, so I couldn't confirm that the version in use has the fix.
- **Custom axios instances:** `discoverFeedsFromUrls` takes the axios instance from its caller. The removed line also overrode any `transformResponse` set on that instance. If a caller sets one that parses JSON, or sets `transformResponse` at all, it will now apply to these requests.
- **JSON feeds:** try discovery against a JSON feed, such as `./feed.json`, and confirm `parseRawFeed` still receives a string.
````

### Can come off: `markdown-pane-acterrorworkaround-react-14853-7df921`

- `SolidOS/markdown-pane`, `src/actErrorWorkaround.ts`, about https://github.com/facebook/react/pull/14853
- The bug is in `react-dom 16.8.6`, and gone in `react-dom 17.0.2`, which the project uses (read from package-lock.json). Three runs each.
- Tested together with `react 17.0.2` (read from package-lock.json), `jsdom 16.7.0` (read from package-lock.json (the only version there, no package.json asks for it))
- Pull request: https://github.com/phoenix-2203/castoff/pull/40, merged, after SonarQube and the GitHub checks passed commit c1399f8
- No patch. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
no patch: Tirion deleted src/actErrorWorkaround.ts. It said: I deleted `src/actErrorWorkaround.ts`. The file held only the workaround: `workaroundActError()`, which hid React's "not wrapped in act" warnings by replacing `console.error`, and the note linking to the React PR. With that removed, there was nothing left to keep. I ran no tests or type check.

**To check:**
- **Callers:** nothing else in this folder uses the function, but it was exported and I could only see this one file. If test files elsewhere in the project import `workaroundActError`, remove those imports and calls, or they will fail to compile.
- **Version:** make sure the installed `react-dom` is 16.9 or later, and that `react-test-renderer` is too if you use it. I had no `package.json` to confirm this.
- **Tests that relied on it:** "not wrapped in act" warnings are now visible again. Any that still appear come from tests that need `await act(async () => ...)` or need to wait for the result. This file had no such checks, so I had no waits to add.

This folder isn't a git repository, so if you need the file back, restore it from your own copy of the project.
````

### Can come off: `core-test-setup-jsdom-2177-8a56c7`

- `dotCMS/core`, `core-web/libs/edit-content/src/test-setup.ts`, about https://github.com/jsdom/jsdom/issues/2177
- The bug is in `jsdom 26.0.0`, and gone in `jsdom 28.1.0`, which the project uses (read from core-web/package.json). Three runs each.
- Pull request: https://github.com/phoenix-2203/castoff/pull/41, merged, after SonarQube and the GitHub checks passed commit 7431d78
- Patch: `runs/2026-12-23T00-46-03.481Z/probes/core-test-setup-jsdom-2177-8a56c7/removal.patch`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

````text
I removed the jsdom CSS workaround from `core-web/libs/edit-content/src/test-setup.ts`. No tests, type check or lint were run.

**Removed**
- The `jsDomCssError` constant and the check that silenced "Could not parse CSS stylesheet" errors.
- The comment linking to jsdom issue 2177, which appeared only once.

**Kept**
- The `console.error` override and `originalConsoleError` are still there. They also silence `XMLHttpRequest`/`AggregateError` noise from jsdom, which is a different problem from the CSS parsing bug.

No imports became unused, and nothing in this file checks a result right after an action, so no waiting was needed.

**To check**
- Run the `edit-content` tests and confirm that "Could not parse CSS stylesheet" no longer shows up in the output. If it does, the jsdom version actually installed may not have the fix. I couldn't check the version because only this one file is in the folder.
- Decide whether the `XMLHttpRequest` filter is still needed.
````

### Still needed

- `microsoft/rushstack`, `heft-plugins/heft-typescript-plugin/src/TypeScriptBuilder.ts`, about https://github.com/microsoft/TypeScript/issues/40058. The bug is still in `typescript 5.9.3`, which the project uses (read from the range ~5.9.3 in heft-plugins/heft-typescript-plugin/package.json)
- `haystackeditor/haystack-editor`, `extensions/typescript-language-features/src/languageFeatures/completions.ts`, about https://github.com/microsoft/TypeScript/issues/12677. The bug is still in `typescript 5.4.5`, which the project uses (read from extensions/package.json)
- `angular/angular-cli`, `packages/angular_devkit/build_angular/src/builders/server/platform-server-exports-loader.ts`, about https://github.com/webpack/webpack/issues/15936. The bug is still in `webpack 5.113.0`, which the project uses (read from packages/angular\_devkit/build\_angular/package.json)
- `microsoft/rushstack`, `eslint/eslint-patch/src/modern-module-resolution.ts`, about https://github.com/eslint/eslint/issues/3458. The bug is still in `eslint 9.37.0`, which the project uses (read from the range ~9.37.0 in eslint/eslint-patch/package.json)
- `refly-ai/refly`, `apps/web/src/utils/dom-patch.ts`, about https://github.com/facebook/react/issues/11538. The bug is still in `react-dom 18.3.1`, which the project uses (read from pnpm-lock.yaml)
- `ArnaudBarre/tsl`, `src/rules/noUnnecessaryCondition/noUnnecessaryCondition.ts`, about https://github.com/microsoft/TypeScript/issues/37160. The bug is still in `typescript 6.0.2`, which the project uses (read from bun.lock)
- `ArnaudBarre/tsl`, `src/rules/noUnnecessaryCondition/noUnnecessaryCondition.test.ts`, about https://github.com/microsoft/TypeScript/issues/37160. The bug is still in `typescript 6.0.2`, which the project uses (read from bun.lock)
- `Maarten88/rrod`, `src/Webapp/ClientApp/lib/signalr/Errors.ts`, about https://github.com/Microsoft/TypeScript/issues/13965. The bug is still in `typescript 2.8.3`, which the project uses (read from src/Webapp/package.json)
- `woldann/exoproc`, `packages/utils/src/errors.ts`, about https://github.com/microsoft/TypeScript/issues/13965. The bug is still in `typescript 5.8.2`, which the project uses (read from package.json)
- `linkedin-developers/linkedin-api-js-client`, `lib/restli-client.ts`, about https://github.com/microsoft/TypeScript/issues/36390. The bug is still in `typescript 4.9.4`, which the project uses (read from package-lock.json)
- `onflow/fcl-js`, `packages/sdk/src/sdk.ts`, about https://github.com/babel/babel/issues/8361. The bug is still in `@babel/preset-typescript 7.25.7`, which the project uses (read from package-lock.json)
- `pcattori/vite-env-only`, `src/macro/transform.ts`, about https://github.com/babel/babel/issues/11889. The bug is still in `@babel/traverse 7.23.7`, which the project uses (read from pnpm-lock.yaml)
- `smashtestio/smashtest`, `src/packages/js/browserinstance.ts`, about https://github.com/sinonjs/sinon/issues/2082. The bug is still in `sinon 14.0.2`, which the project uses (read from the range ^14.0.0 in package.json)
- `oaknational/Oak-Web-Application`, `src/utils/generics.ts`, about https://github.com/microsoft/TypeScript/issues/31501. The bug is still in `typescript 5.9.3`, which the project uses (read from pnpm-lock.yaml)
- `MetaMask/accounts`, `packages/keyring-utils/src/typing.ts`, about https://github.com/microsoft/TypeScript/issues/31501. The bug is still in `typescript 5.8.3`, which the project uses (read from yarn.lock)
- `dhiway/cord.js`, `packages/types/src/DidDocument.ts`, about https://github.com/microsoft/TypeScript/issues/26255. The bug is still in `typescript 5.8.3`, which the project uses (read from yarn.lock)
- `KILTprotocol/sdk-js`, `packages/did/src/DidDetails/DidDetails.ts`, about https://github.com/microsoft/TypeScript/issues/26255. The bug is still in `typescript 4.8.3`, which the project uses (read from yarn.lock)
- `Sebazzz/financial-app`, `src/App/js/AppFramework/Forms/ValidationMessage.ts`, about https://github.com/Microsoft/TypeScript/issues/21517. The bug is still in `typescript 3.6.4`, which the project uses (read from src/App/package.json)
- `unsplash/uploader-prototype`, `src/helpers/object.ts`, about https://github.com/Microsoft/TypeScript/issues/14409. The bug is still in `typescript 3.0.3`, which the project uses (read from yarn.lock)
- `trackit/aws-cognito-boilerplate`, `src/shared/utils.ts`, about https://github.com/webpack/webpack/issues/6680. The bug is still in `webpack 4.42.1`, which the project uses (read from yarn.lock)
- `Common-Ground-DAO/commonground`, `srv/util/axios.ts`, about https://github.com/axios/axios/issues/5929. The bug is still in `axios 1.20.0`, which the project uses (read from srv/yarn.lock)
- `EightfoldAI/octuple`, `src/components/Grid/Grid.types.ts`, about https://github.com/facebook/react/issues/17883. The bug is still in `react-dom 17.0.2`, which the project uses (read from package.json)
- `callstack/ai-cli`, `src/commands/chat/cli-options.ts`, about https://github.com/yargs/yargs/issues/1116. The bug is still in `yargs 17.7.2`, which the project uses (read from yarn.lock)
- `erickeller/lxdhub`, `packages/api/src/app.controller.spec.ts`, about https://github.com/facebook/jest/issues/1377. The bug is still in `jest 24.8.0`, which the project uses (read from packages/api/package.json)
- `erickeller/lxdhub`, `packages/api/src/image/image.service.spec.ts`, about https://github.com/facebook/jest/issues/1377. The bug is still in `jest 24.8.0`, which the project uses (read from packages/api/package.json)
- `ajmokotoff/SSTx-Helloworld`, `typescript/ec2-instance-connect-endpoint/.projenrc.ts`, about https://github.com/typescript-eslint/typescript-eslint/issues/251. The bug is still in `@typescript-eslint/parser 5.62.0`, which the project uses (read from the range ^5 in typescript/ec2-instance-connect-endpoint/package.json)
- `virajp/linter`, `src/plugins/typescript/rules/no-unnecessary-condition.ts`, about https://github.com/microsoft/TypeScript/issues/37160. The bug is still in `typescript 6.0.3`, which the project uses (read from package.json)
- `JetBrains/teamcity-ui`, `src/utils/object.ts`, about https://github.com/Microsoft/TypeScript/issues/12870. The bug is still in `typescript 6.0.3`, which the project uses (read from package-lock.json)
- `lovrozagar/solidports`, `packages/recharts/src/index.ts`, about https://github.com/babel/babel/issues/11464. The bug is still in `@babel/preset-typescript 7.29.7`, which the project uses (read from packages/recharts/package.json)
- `elumeo/jfs-core`, `src/API/HTTP/HttpClient.ts`, about https://github.com/axios/axios/issues/736. The bug is still in `axios 1.13.1`, which the project uses (read from package.json)
- `paolotiu/paymongo`, `packages/core/src/Paymongo/Paymongo.ts`, about https://github.com/axios/axios/issues/1180. The bug is still in `axios 0.21.4`, which the project uses (read from yarn.lock)
- `Thilas/plex-betaseries-webhook`, `src/betaseries/betaseries.ts`, about https://github.com/axios/axios/issues/5311. The bug is still in `axios 1.22.0`, which the project uses (read from package.json)
- `ministryofjustice/hmpps-allocate-key-workers-ui`, `server/middleware/validationMiddleware.ts`, about https://github.com/colinhacks/zod/issues/479. The bug is still in `zod 4.6.7`, which the project uses (read from package-lock.json)
- `PhyExDB/PhyExDB`, `shared/types/User.type.ts`, about https://github.com/colinhacks/zod/issues/479. The bug is still in `zod 3.24.2`, which the project uses (read from package-lock.json)
- `raulfdm/layerfig`, `packages/config/src/types.ts`, about https://github.com/colinhacks/zod/issues/5069. The bug is still in `zod 4.4.3`, which the project uses (read from bun.lock)
- `kisaragi-hiu/elpas`, `data/schema.ts`, about https://github.com/colinhacks/zod/issues/149. The bug is still in `zod 3.24.2`, which the project uses (read from data/bun.lock)
- `Dust-Mail/desktop`, `src/utils/hooks/useFetchClient.ts`, about https://github.com/colinhacks/zod/issues/493. The bug is still in `zod 3.22.4`, which the project uses (read from package-lock.json)
- `marketen08/nextnetlogintest`, `src/lib/utils.ts`, about https://github.com/colinhacks/zod/issues/454. The bug is still in `zod 4.1.8`, which the project uses (read from package-lock.json)
- `steven-mt/fgo-item-planner`, `app/_utils/zod.ts`, about https://github.com/colinhacks/zod/issues/1118. The bug is still in `zod 3.22.4`, which the project uses (read from pnpm-lock.yaml)
- `lil-lab/recnet`, `libs/recnet-api-model/src/lib/api/invite-code.ts`, about https://github.com/colinhacks/zod/issues/1630. The bug is still in `zod 3.25.76`, which the project uses (read from the range ^3.22.4 in libs/recnet-api-model/package.json)
- `activeviam/atoti-ui-migration`, `src/_addErrorToReport.ts`, about https://github.com/lodash/lodash/issues/3414. The bug is still in `lodash 4.17.21`, which the project uses (read from yarn.lock)
- `activeviam/atoti-ui-migration`, `src/_addCorruptFileErrorToReport.ts`, about https://github.com/lodash/lodash/issues/3414. The bug is still in `lodash 4.17.21`, which the project uses (read from yarn.lock)
- `fizzstudio/ParaCharts`, `ai.vite.config.ts`, about https://github.com/immerjs/immer/issues/557. The bug is still in `immer 10.2.0`, which the project uses (read from package-lock.json)
- `prodioslabs/next-cms`, `packages/auth/src/index.ts`, about https://github.com/nextauthjs/next-auth/issues/572. The bug is still in `next-auth 4.22.1`, which the project uses (read from pnpm-lock.yaml)
- `chakra-ui/chakra-ui`, `vitest.setup.ts`, about https://github.com/jsdom/jsdom/issues/2524. The bug is still in `jsdom 26.1.0`, which the project uses (read from package.json)
- `undergroundwires/privacy.sexy`, `tests/shared/bootstrap/BlobPolyfill.ts`, about https://github.com/jsdom/jsdom/issues/2555. The bug is still in `jsdom 26.0.0`, which the project uses (read from package-lock.json)
- `pulumi/pulumi`, `sdk/nodejs/cmd/run/run.ts`, about https://github.com/microsoft/TypeScript/issues/43329. The bug is still in `typescript 3.8.3`, which the project uses (read from sdk/nodejs/package.json)
- `merceyz/babel-plugin-optimize-clsx`, `src/utils/strings.ts`, about https://github.com/babel/babel/issues/9242. The bug is still in `@babel/types 7.6.1`, which the project uses (read from yarn.lock)
- `apollographql/apollo-utils`, `jest.config.base.ts`, about https://github.com/jestjs/jest/issues/14305. The bug is still in `jest-snapshot 29.7.0`, which the project uses (read from package-lock.json (the only version there, no package.json asks for it))
- `no23reason/jest-trx-results-processor`, `src/trx-generator.ts`, about https://github.com/facebook/jest/issues/6924. The bug is still in `jest 26.6.3`, which the project uses (read from yarn.lock)
- `tc39/ecmarkdown`, `src/node-types.ts`, about https://github.com/microsoft/TypeScript/issues/39556. The bug is still in `typescript 3.8.3`, which the project uses (read from package-lock.json)
- `descope/descope-js`, `packages/sdks/vue-sdk/src/sdk.ts`, about https://github.com/microsoft/TypeScript/issues/42873. The bug is still in `typescript 5.4.5`, which the project uses (read from pnpm-lock.yaml)
- `RADAR-base/ManagementPortal`, `src/main/webapp/app/core/util/operators.ts`, about https://github.com/microsoft/TypeScript/issues/16069. The bug is still in `typescript 4.3.5`, which the project uses (read from yarn.lock)
- `descope/descope-js`, `packages/widgets/user-profile-widget/src/lib/index.ts`, about https://github.com/microsoft/TypeScript/issues/42873. The bug is still in `typescript 5.4.5`, which the project uses (read from pnpm-lock.yaml)
- `hyanmandian/micro-easy`, `src/utils.ts`, about https://github.com/Microsoft/TypeScript/issues/19370. The bug is still in `typescript 3.8.3`, which the project uses (read from package-lock.json)
- `agriculturegovau/agds-next`, `packages/react/src/core/utils/useId/useId.ts`, about https://github.com/webpack/webpack/issues/14814. The bug is still in `webpack 5.97.1`, which the project uses (read from yarn.lock)
- `SirPepe/ornament`, `src/decorators.ts`, about https://github.com/babel/babel/issues/16373. The bug is still in `@babel/plugin-proposal-decorators 7.28.6`, which the project uses (read from package-lock.json)
- `joebowbeer/regsync`, `src/util.ts`, about https://github.com/sindresorhus/got/issues/1090. The bug is still in `got 10.7.0`, which the project uses (read from package-lock.json)
- `tz1and/tezland-react-app`, `src/setupTests.ts`, about https://github.com/jsdom/jsdom/issues/2555. The bug is still in `jsdom 21.1.0`, which the project uses (read from yarn.lock)
- `notaphplover/one-game`, `packages/backend/apps/user/backend-user-application/src/users/application/handlers/CreateUserUseCaseHandler.spec.ts`, about https://github.com/jestjs/jest/issues/14874. The bug is still in `jest 29.7.0`, which the project uses (read from packages/backend/apps/user/backend-user-application/package.json)

## What needs you

- Look at the open pull request https://github.com/phoenix-2203/castoff/pull/28 for `apps-helpers-typescript-44373-f2c265`: SonarQube failed it (new\_duplicated\_lines\_density is 15.9, the limit is 3), and the repair did not work: tirion exited 1: non-interactive prompt requested permission; this permission needs an explicit non-interactive choice; --prompt-permission-mode allow-and-record allows this request once and records it, --prompt-permission-mode auto-approve-ask allows each request once without saving rules, and a matching PermissionRequest hook can answer the request
- Look at the open pull request https://github.com/phoenix-2203/castoff/pull/37 for `example-repo-zip0-formatutils-babel-8741-e1ea1f`: SonarQube failed it (new\_security\_rating is 4, the limit is 1; probes/example-repo-zip0-formatutils-babel-8741-e1ea1f/probe.mjs:20 javascript:S1523: Make sure that this dynamic injection or execution of code is safe.), also after one repair
- Write the patch for `t2-storagemanager-typescript-7294-e4d754` by hand: no patch: Tirion changed nothing. It said: I removed nothing: \`StorageManager.ts\` is unchanged, because taking the workaround out would almost certainly break the build. This comes from reading the types, not from a compile, since shell access is blocked in this run. \*\*Why the fix doesn't cover this file\*\* The TypeScript fix handles calls on a plain union such as \`A\[\] \| B\[\]\`. Here the value is \`StorageKeyReturnType\[T\]\`, where \`T\` is a generic parameter of the class. The method signatures use \`ArrayElem\<StorageKeyReturnType\[T\]\>\`, which TypeScript can't work out inside the class. Without \`fixArrayType\`: - \*\*\`entities.push(element)\`\*\* fails. On a union of arrays, \`push\` only accepts a value that fits every member type at once, and \`element\` fits just one. - \*\*\`predicate(entities\[i\])\`\*\* fails. The array element can't be assigned to the unresolved \`ArrayElem\<...\>\` type. - \*\*\`find\`, \`some\` and \`filter\`\*\*: passing \`predicate\` to \`find\` or \`some\`, or calling it inside \`filter\`, fails for the same reason, at least in strict mode. Calling these methods on unions of arrays also generally needs TypeScript 5.2 or later, not just the original fix. The only ways I found around this are new \`any\` casts, which would be the same workaround in another form, or a wider change to the types. I kept the comment and its links because they explain why the helper is there. \*\*What a person should check\*\* - \*\*Confirm it:\*\* replace each \`fixArrayType(entities)\` with \`entities\`, delete the helper and run the project's type check. If it passes, my reading is wrong and the helper and comment can go. - \*\*\`ArrayElem\`:\*\* it is exported and the public method signatures use it, so keep it even if the helper goes. This folder contains only this one file, so I couldn't see whether others import it. - \*\*Timing:\*\* nothing here needs an added wait, as the fix only affects type checking. I also created a scratch script outside the project and deleted it without it ever running. The folder \`/private/tmp/sm-scratch-7294\` may still be there, empty, and is safe to delete.
- Write the patch for `markdown-pane-acterrorworkaround-react-14853-7df921` by hand: no patch: Tirion deleted src/actErrorWorkaround.ts. It said: I deleted \`src/actErrorWorkaround.ts\`. The file held only the workaround: \`workaroundActError()\`, which hid React's "not wrapped in act" warnings by replacing \`console.error\`, and the note linking to the React PR. With that removed, there was nothing left to keep. I ran no tests or type check. \*\*To check:\*\* - \*\*Callers:\*\* nothing else in this folder uses the function, but it was exported and I could only see this one file. If test files elsewhere in the project import \`workaroundActError\`, remove those imports and calls, or they will fail to compile. - \*\*Version:\*\* make sure the installed \`react-dom\` is 16.9 or later, and that \`react-test-renderer\` is too if you use it. I had no \`package.json\` to confirm this. - \*\*Tests that relied on it:\*\* "not wrapped in act" warnings are now visible again. Any that still appear come from tests that need \`await act(async () =\> ...)\` or need to wait for the result. This file had no such checks, so I had no waits to add. This folder isn't a git repository, so if you need the file back, restore it from your own copy of the project.
- `umijs/father`, `tests/dev.test.ts`, about https://github.com/facebook/jest/issues/6034. The probe did not show the bug in `jest 27.5.1`, so it proves nothing
- `umijs/father`, `tests/config.test.ts`, about https://github.com/facebook/jest/issues/6034. The probe did not show the bug in `jest 27.5.1`, so it proves nothing
- `Azure/azure-sdk-for-js`, `common/tools/eslint-plugin-azure-sdk/src/configs/index.ts`, about https://github.com/typescript-eslint/typescript-eslint/issues/10899. The probe did not show the bug in `typescript-eslint 8.39.1`, so it proves nothing
- `gcanti/io-ts`, `src/index.ts`, about https://github.com/Microsoft/TypeScript/issues/13455. The probe did not show the bug in `typescript 2.2.1`, so it proves nothing
- `neoclide/coc-tsserver`, `src/server/features/completionItemProvider.ts`, about https://github.com/Microsoft/TypeScript/issues/27321. The probe did not show the bug in `typescript 3.0.3`, so it proves nothing
- `jscottsmith/react-scroll-parallax`, `src/testUtils/createNodeMock.ts`, about https://github.com/facebook/react/issues/7740. The probe did not show the bug in `react-test-renderer 15.3.2`, so it proves nothing
- `vazco/uniforms`, `packages/uniforms/src/randomIds.ts`, about https://github.com/facebook/react/issues/4000. The probe did not show the bug in `react 16.0.0`, so it proves nothing
- `porsche-design-system/porsche-design-system`, `packages/components/src/utils/dom/getDirectChildHTMLElement.ts`, about https://github.com/jsdom/jsdom/issues/3141. The probe did not show the bug in `jsdom 20.0.0`, so it proves nothing
- `porsche-design-system/porsche-design-system`, `packages/components/src/utils/dom/getDirectChildHTMLElements.ts`, about https://github.com/jsdom/jsdom/issues/3141. The probe did not show the bug in `jsdom 20.0.0`, so it proves nothing
- `porsche-design-system/porsche-design-system`, `packages/components/src/utils/validation/getOnlyChildOfKindHTMLElementOrThrow.spec.ts`, about https://github.com/jsdom/jsdom/issues/2998. The probe did not show the bug in `jsdom 26.0.0`, so it proves nothing
- `snyk/kubernetes-monitor`, `test/helpers/exec.ts`, about https://github.com/facebook/jest/issues/9341. The probe did not show the bug in `jest 27.5.1`, so it proves nothing
- `ant-design/pro-editor`, `src/types/schema.ts`, about https://github.com/Microsoft/TypeScript/issues/3496. The probe did not show the bug in `typescript 1.6.2`, so it proves nothing
- `laverdet/xxscreeps`, `packages/xxscreeps/schema/index.ts`, about https://github.com/microsoft/TypeScript/issues/10530. The probe did not show the bug in `typescript 5.2.2`, so it proves nothing
- `UgnisSoftware/design-system-builder`, `src/components/Radio/src/use-radio.ts`, about https://github.com/facebook/react/issues/18591. The probe did not show the bug in `react-dom 17.0.1`, so it proves nothing
- `digdir/designsystemet`, `packages/react/src/components/Combobox/utilities.ts`, about https://github.com/facebook/react/issues/10135. The probe did not show the bug in `react-dom 15.6.1`, so it proves nothing
- `turkerdev/fastify-type-provider-zod`, `src/zod-to-json.ts`, about https://github.com/colinhacks/zod/issues/4750. The probe did not show the bug in `zod 3.25.71`, so it proves nothing
- `alkafinance/venice`, `packages/util/zod-function-utils.ts`, about https://github.com/colinhacks/zod/issues/1264. The probe did not show the bug in `zod 3.19.0`, so it proves nothing
- `traversable/schema`, `packages/zod-test/src/generator.ts`, about https://github.com/colinhacks/zod/issues/4353. The probe did not show the bug in `zod 3.24.4`, so it proves nothing
- `Grunet/keyboard-testing-library`, `test/index.test.ts`, about https://github.com/facebook/jest/issues/1224. The probe did not show the bug in `jest 13.0.0`, so it proves nothing
- `Saeris/tmdb-api`, `src/__TEST__/index.spec.ts`, about https://github.com/facebook/jest/issues/6434. The probe did not show the bug in `jest 23.1.0`, so it proves nothing
- `lidofinance/reef-knot`, `packages/ui-lido-legacy/src/ui-react/utils/styledWrapper.ts`, about https://github.com/styled-components/styled-components/issues/115. The probe did not show the bug in `styled-components 1.0.10`, so it proves nothing
- `vladzdev/reflexy`, `src/styled/StyledReflexyWebpackPlugin.ts`, about https://github.com/webpack/webpack/issues/13957. The probe did not show the bug in `webpack 5.97.1`, so it proves nothing
- `IntelliTect/Coalesce`, `src/coalesce-vue/src/api-client.ts`, about https://github.com/axios/axios/issues/2468. The probe did not show the bug in `axios 0.27.2`, so it proves nothing
- `team-odsi/veda-ui`, `packages/veda-ui/src/utils/use-async-error.ts`, about https://github.com/facebook/react/issues/14981. The probe did not show the bug in `react 16.8.3`, so it proves nothing
- `rauf-21/forum-api`, `src/infrastructures/security/password-hash-bcrypt.test.ts`, about https://github.com/jestjs/jest/issues/11019. The probe did not show the bug in `jest 27.2.4`, so it proves nothing
- `jmquigley/gadgets`, `bin/workaround.ts`, about https://github.com/facebook/jest/issues/4545. The probe did not show the bug in `jest 21.2.1`, so it proves nothing
- `johnmartel/typescript-template`, `jest.config.ts`, about https://github.com/kulshekhar/ts-jest/issues/917. The probe did not show the bug in `ts-jest 25.2.1`, so it proves nothing
- `sneko/hyperlink-middleware`, `test/watcher.spec.ts`, about https://github.com/facebook/jest/issues/5266. The probe did not show the bug in `jest-environment-jsdom 22.0.5`, so it proves nothing
- `ubiq/pyrus`, `jest_config/test-utils.ts`, about https://github.com/facebook/jest/issues/5785. The probe did not show the bug in `jest 22.4.2`, so it proves nothing
- `andrew-yangy/bunbun`, `packages/mui-utils/src/useId/useId.ts`, about https://github.com/webpack/webpack/issues/14814. The probe did not show the bug in `webpack 5.104.1`, so it proves nothing
- `bicyclejs/ts-bicycle`, `src/formatResult.ts`, about https://github.com/prettier/prettier/issues/3823. The probe did not show the bug in `prettier 1.10.2`, so it proves nothing
- `capralifecycle/cdk-cloudfront-auth`, `src/handlers/util/axios.ts`, about https://github.com/axios/axios/issues/3219. The probe did not show the bug in `axios 0.20.0`, so it proves nothing
- `navikt/pam-stillingsok`, `src/app/_common/googleTranslateWorkaround/googleTranslateWorkaround.ts`, about https://github.com/facebook/react/issues/11538. The probe did not show the bug in `react-dom 16.4.2`, so it proves nothing
- `gsoldatov/site_frontend`, `src/util/components.ts`, about https://github.com/facebook/react/issues/5517. The probe did not show the bug in `react 0.14.3`, so it proves nothing
- `arhoads76/waku`, `packages/waku/src/minimal/client.ts`, about https://github.com/facebook/react/issues/33937. The probe did not show the bug in `react 19.1.0`, so it proves nothing
- `Lokicoule/react-boilerplate`, `src/utils/lazyImport.ts`, about https://github.com/facebook/react/issues/14603. The probe did not show the bug in `react 16.7.0`, so it proves nothing
- `swelden/genshin-list`, `backend/schema.ts`, about https://github.com/colinhacks/zod/issues/4143. The probe did not show the bug in `zod 4.1.3`, so it proves nothing
- `markdownee/markdownee`, `packages/schema/src/canonical-json-schema.ts`, about https://github.com/colinhacks/zod/issues/4134. The probe did not show the bug in `zod 3.24.4`, so it proves nothing
- `amchappell9/vette-tracker`, `src/utils/typeHelpers.ts`, about https://github.com/colinhacks/zod/issues/831. The probe did not show the bug in `zod 3.11.6`, so it proves nothing
- `markdownee/markdownee`, `packages/schema/src/apify/to-apify-schema.ts`, about https://github.com/colinhacks/zod/issues/4134. The probe did not show the bug in `zod 3.24.4`, so it proves nothing
- `mao-sz/chesslines`, `packages/zodSchemas/src/index.ts`, about https://github.com/colinhacks/zod/issues/4458. The probe did not show the bug in `zod 3.25.20`, so it proves nothing
- `highcharts/highcharts`, `test/ts-node-unit-tests/test-utils.ts`, about https://github.com/jsdom/jsdom/issues/918. The probe did not show the bug in `jsdom 1.0.3`, so it proves nothing
- `auth0/auth0-nuxt`, `packages/auth0-nuxt/vitest.config.ts`, about https://github.com/nuxt/nuxt/pull/34739. The probe did not show the bug in `nuxt 4.4.2`, so it proves nothing
- `pradhankukiran/gracemark-quote`, `package/src/core.ts`, about https://github.com/vercel/next.js/issues/76881. The probe did not show the bug in `next 15.2.4`, so it proves nothing
- `lobbystack/lobbystack`, `apps/admin/src/lib/dom-translation-guard.ts`, about https://github.com/facebook/react/issues/11538. The probe did not show the bug in `react-dom 16.4.2`, so it proves nothing
- `gethubai/hubai-desktop`, `.erb/configs/webpack.config.main.prod.ts`, about https://github.com/mqttjs/MQTT.js/issues/1233. The probe did not show the bug in `mqtt 4.3.7`, so it proves nothing
- `davidsoft318/Maskbook`, `packages/maskbook/webpack.config.ts`, about https://github.com/webpack/webpack-cli/issues/1955. The probe did not show the bug in `webpack-cli 4.6.0`, so it proves nothing
- `livebud/bud`, `package/viewer/svelte/dom_runtime.ts`, about https://github.com/sveltejs/svelte/issues/6584. The probe did not show the bug in `svelte 5.1.4`, so it proves nothing
- `ceramicnetwork/js-ceramic`, `packages/streamid/src/commit-id.ts`, about https://github.com/babel/babel/issues/4452. The probe did not show the bug in `@babel/plugin-transform-classes 8.1.7`, so it proves nothing
- `linkedin-developers/linkedin-api-js-client`, `examples/retry-and-interceptors.ts`, about https://github.com/axios/axios/issues/5089. The probe did not show the bug in `axios 1.11.0`, so it proves nothing
- `NoelDeMartin/umai`, `src/utils/web-parsing.test.ts`, about https://github.com/facebook/jest/issues/12183. The probe did not show the bug in `jest 27.4.5`, so it proves nothing
- `NoelDeMartin/umai`, `src/framework/forms/index.test.ts`, about https://github.com/facebook/jest/issues/12183. The probe did not show the bug in `jest 27.4.5`, so it proves nothing
- `NoelDeMartin/umai`, `src/services/CookbookService.test.ts`, about https://github.com/facebook/jest/issues/12183. The probe did not show the bug in `jest 27.4.5`, so it proves nothing
- `Sebazzz/financial-app`, `src/App/js/App/Pages/Report/BudgetPage.ts`, about https://github.com/Microsoft/TypeScript/issues/20215. The probe did not show the bug in `typescript 5.1.6`, so it proves nothing
- `Sebazzz/financial-app`, `src/App/js/App/Pages/Archive/SheetStatisticsPage.ts`, about https://github.com/Microsoft/TypeScript/issues/20215. The probe did not show the bug in `typescript 5.1.6`, so it proves nothing
- `magichourhq/magic-hour-node`, `src/core/zod.ts`, about https://github.com/colinhacks/zod/issues/3730. The probe did not show the bug in `zod 4.4.1`, so it proves nothing
- `jansabbe/todo-app`, `frontend/src/setupTests.ts`, about https://github.com/mswjs/msw/issues/1625. The probe did not show the bug in `msw 2.1.4`, so it proves nothing
- `CrownFramework/svelte-summit`, `src/hydrate.ts`, about https://github.com/sveltejs/svelte/issues/4056. The probe did not show the bug in `svelte 5.13.0`, so it proves nothing
- `esmbly/esmbly`, `packages/cli/tests/commands/run.test.ts`, about https://github.com/yargs/yargs/issues/1069. The probe did not show the bug in `yargs 18.2.0`, so it proves nothing
- `notaphplover/one-game`, `packages/backend/apps/game/backend-game-application/src/games/application/handlers/GameIdPassTurnQueryV1Handler.spec.ts`, about https://github.com/jestjs/jest/issues/14874. The probe did not show the bug in `jest 29.7.0`, so it proves nothing
- `khulnasoft/kubernetes-monitor`, `helpers/exec.ts`, about https://github.com/facebook/jest/issues/9341. The probe did not show the bug in `jest 27.5.1`, so it proves nothing
- `madkingsag/stilt`, `packages/util/src/index.ts`, about https://github.com/facebook/jest/issues/11434. The probe did not show the bug in `jest 30.4.2`, so it proves nothing
- Before you use a patch, run the project's own tests. The probes are about the packages, not about the patches

## What went wrong

- `Instawork/hyperview`, `hyperview/test/assets-transformer.ts`, about https://github.com/facebook/jest/issues/2663. the probe could not tell on the current version: old exited 1, 1, 1, current exited 2, 2, 2
- `open-telemetry/opentelemetry-js`, `api/test/tree-shaking/tree-shaking.test.ts`, about https://github.com/webpack/webpack/issues/18242. the probe could not tell on the current version: old exited 1, 1, 1, current exited 2, 2, 2
- `jestjs/jest`, `packages/jest-snapshot/src/InlineSnapshots.ts`, about https://github.com/prettier/prettier/issues/3150. the probe could not tell on the current version: old exited 1, 1, 1, current exited 2, 2, 2
- `RequestPolicyContinued/requestpolicy`, `src/content/lib/classes/set.ts`, about https://github.com/Microsoft/TypeScript/issues/10853. the probe could not tell on the current version: old exited 1, 1, 1, current exited 2, 2, 2
- `code-pushup/cli`, `packages/models/src/lib/core-config.ts`, about https://github.com/colinhacks/zod/issues/454. the probe could not tell on the current version: old exited 1, 1, 1, current exited 2, 2, 2
- `hpi-sam/fuesim-digital`, `frontend/src/main.ts`, about https://github.com/immerjs/immer/issues/557. the probe could not tell on the current version: old exited 1, 1, 1, current exited 2, 2, 2
- `marcalexiei/fastify-type-provider-zod`, `src/zod-to-json.ts`, about https://github.com/colinhacks/zod/issues/4281. the probe could not tell on the current version: old exited 1, 1, 1, current exited 2, 2, 2

## What was not tested

No project's own test suite was run, for any note.

### Cannot be tested here

- `storybookjs/storybook`, `code/builders/builder-webpack5/src/preview/virtual-module-mapping.ts`, about https://github.com/webpack/webpack/issues/15541. needs a browser
- `AdaptiveConsulting/ReactiveTraderCloud`, `packages/client/src/client/utils/usePopUpMenu.ts`, about https://github.com/facebook/react/issues/23097. needs a browser
- `api3dao/airnode`, `packages/airnode-node/test/helpers/import.ts`, about https://github.com/facebook/jest/issues/6914. no package.json above the file asks for @babel/preset-env
- `api3dao/airnode`, `packages/airnode-node/test/setup/init/set-define-property.ts`, about https://github.com/facebook/jest/issues/6914. no package.json above the file asks for @babel/preset-env
- `angelozerr/tslint-language-service`, `src/index.ts`, about https://github.com/Microsoft/TypeScript/issues/15344. needs Windows
- `finos/legend-studio`, `packages/legend-extension-tracer-zipkin/src/CJS__Zipkin.cts`, about https://github.com/microsoft/TypeScript/issues/49298. no package.json above the file asks for @sindresorhus/is
- `uiwjs/react-color`, `packages/drag-event-interactive/src/utils.ts`, about https://github.com/facebook/react/issues/19651. needs a browser
- `equinor/design-system`, `packages/eds-utils/src/utils/setReactInputValue.ts`, about https://github.com/facebook/react/issues/10135. no package.json above the file asks for jsdom, and pnpm-lock.yaml holds several versions: 24.1.3, 26.1.0
- `researchspace/researchspace`, `src/main/web/components/ui/template/TemplateItemComponent.ts`, about https://github.com/facebook/react/issues/9242. needs a browser
- `mozilla/perfcompare`, `src/components/CompareResults/overTimeLoader.ts`, about https://github.com/remix-run/react-router/issues/11864. no package.json above the file asks for react-router-dom
- `MinhPham131204/benign-npm-package-1`, `bitgo-forks-avalanchejs/src/vms/common/evmUnsignedTx.test.ts`, about https://github.com/facebook/jest/issues/12377. no package.json above the file asks for jest-worker
- `virajp/linter`, `src/plugins/typescript/rules/no-floating-promises.ts`, about https://github.com/typescript-eslint/typescript-eslint/issues/11947. no package.json above the file asks for @typescript-eslint/eslint-plugin
- `Dr4goniez/mwbot-ts`, `src/Mwbot.ts`, about https://github.com/axios/axios/issues/5267. intermittent network failure that depends on a remote server resetting connections; the issue gives no reliable reproduction
- `marcuswestin/js.ui`, `reactive.ts`, about https://github.com/facebook/react/issues/18026. needs a browser with React DevTools to see the displayed component name
- `greenriver/hmis-frontend`, `src/hooks/useSearchParamState.ts`, about https://github.com/remix-run/react-router/issues/8393. no package.json above the file asks for react-router-dom
- `HSLdevcom/jore4-ui`, `ui/src/utils/useRequiredParams.ts`, about https://github.com/remix-run/react-router/issues/8498. ui/package.json asks for typescript "catalog:", and no readable lockfile says which version that is
- `catamphetamine/anychan`, `src/pages/Thread/useAutoUpdate.ts`, about https://github.com/facebook/react/issues/20555. no package.json above the file asks for jsdom
- `RonasIT/axios-api-client`, `src/interceptors/form-data.ts`, about https://github.com/axios/axios/issues/4823. needs React Native on Android
- `ZenFlux/zenflux`, `packages-react/react-dom-bindings/src/client/ReactDOMComponent.ts`, about https://github.com/facebook/react/issues/11807. needs a browser (Internet Explorer 11)
- `brillout/react-streaming`, `src/shared/useSuspense.ts`, about https://github.com/facebook/react/issues/24669. no package.json above the file asks for jsdom
- `walvekarnikhil/amplify-s3-chunk-upload`, `src/axios-http-handler.ts`, about https://github.com/axios/axios/issues/1535. no package.json above the file asks for jsdom
- `mattjennings/merlyn`, `examples/megabot/src/lib/util/svelte.ts`, about https://github.com/sveltejs/svelte/issues/4056. no package.json above the file asks for jsdom
- `notaphplover/one-game`, `packages/backend/apps/game/backend-game-application/src/games/application/handlers/CreateGameUseCaseHandler.spec.ts`, about https://github.com/jestjs/jest/issues/14874. no package.json above the file asks for jest-environment-node
- `swallville/MoviesTest`, `jest.config.ts`, about https://github.com/facebook/jest/issues/11956. not an npm package: the bug is in Node.js itself (vm.Script compilation cache) and only shows on affected Node versions, from 16.11.0 until the fixes in 18.20.0, 20.10.0 and 21.1.0

### Not a workaround

- `reduxjs/redux-toolkit`, `packages/toolkit/src/tests/combinedTest.test.ts`, about https://github.com/immerjs/immer/issues/533. the note only mentions the link
- `reduxjs/redux-toolkit`, `packages/toolkit/src/entities/tests/state_adapter.test.ts`, about https://github.com/immerjs/immer/issues/533. the note only mentions the link
- `siteping/siteping`, `packages/server/src/validation.ts`, about https://github.com/colinhacks/zod/issues/2697. the note only mentions the link
- `confluentinc/vscode`, `src/docker/configs.ts`, about https://github.com/nodejs/undici/issues/1489. the note only mentions the link
- `expreva/tstree`, `src/ts-estree/ts-nodes.ts`, about https://github.com/typescript-eslint/typescript-eslint/issues/2388. the link is the change that added the workaround
- `Elindorath/eslint-plugin`, `src/configs/plugins/canonical/language-javascript.ts`, about https://github.com/eslint/eslint/issues/15261. the note only mentions the link
- `writewhisker/whisker-editor-web`, `vitest.setup.ts`, about https://github.com/sveltejs/svelte/issues/9388. the note only mentions the link
- `registreerocks/registree-core`, `src/common/amount.union.regression.spec.ts`, about https://github.com/graphql/graphql-js/issues/1093. the note only mentions the link
- `PaulDThomas/simple-table`, `src/setupTests.ts`, about https://github.com/jsdom/jsdom/issues/3746. the note only mentions the link

## The clock

- start: 2026-12-23 00:46:03 UTC
- end: 2026-12-23 07:48:28 UTC
- longest unbroken stretch: 7 h 2 min, with 7 h 2 min of working time
- working time: 7 h 2 min
- waiting time: 0 s
- gaps: 0
- restarts: 0
- PASS: the most working time in one stretch without a restart or gap is 7 h 2 min, 6 h are needed

## Verdicts

| Verdict | Notes |
|---|---|
| `healed` | 33 |
| `still_broken` | 60 |
| `not_reproduced` | 62 |
| `flaky` | 0 |
| `not_a_workaround` | 9 |
| `not_fixed_upstream` | 0 |
| `cannot_test` | 24 |
| `error` | 7 |

