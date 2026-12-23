Blind check, written 23 Dec before reading any review of these patches. Time: 11:41 UTC
bad: azure-sdk (type errors in the patched file, tsc run), xxscreeps (removes assertVariant, still imported in mods/meta/visual/model.ts, tsc run), legend-studio (removes only a comment)
no problem found: pro-editor (tsc run), gadgets (tsc run, leaves an empty file), hubai (read), venice (tsc run, same errors), coalesce (tsc run, same errors)
no patch written: hyperview, uniforms

Recheck patches, written 12:29 UTC, before any review of that run.
bad: xxscreeps, legend-studio (as above), genshin (new type error in backend/format.ts, tsc run)
no problem found: venice, coalesce (as above), financial-app x2 (tsc run, same errors before and after), todo-app (its 5 tests pass before and after)

Patch of the second recheck, written 13:47 UTC, before any review of it.
bad: jest-inlinesnapshots-prettier-3150 (this code runs with the user's own Prettier from 1.5.0 up to 3, and the bug is in 1.7.4, so older versions still need the line; read)

Result: the Reviewer flagged all 5 bad ones (azure-sdk, xxscreeps, legend-studio, genshin, jest-inlinesnapshots) and passed 7 of the 8 others. It flagged todo-app with a "cannot tell".
