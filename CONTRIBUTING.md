# Contributing to p6a-shader

Thank you for your interest in contributing! Here's everything you need to get started.

## Getting Started

### Prerequisites

- Node 24 or 26 (isolated-vm 7 has prebuilt binaries for these)
- Git
- No browser: the browser suite runs the browser runner in Node

### Building and testing

```bash
git clone https://github.com/partoska/p6a-shader.git
cd p6a-shader
npm install

npm run build      # dist/: index.js (+ .mjs), cli.js, check.js (+ .mjs), browser.mjs, worker.js, v1.mjs
npm test           # builds, then node --test on test/*.test.mts
npm run test:package  # packs and tests both packages in separate empty projects
npm run pack:all      # builds both release tarballs in pack/
npm run test:large    # every example on a 48 MP photo, with no fonts (a few minutes)
npm run typecheck  # sources, types/v1.d.ts and the example scripts
npm run lint       # Biome: format and lint (npm run lint:fix to apply)
npm run demo       # browser demo on http://localhost:3099/demo/
```

Tests are `.mts` files that Node runs directly and that import the built
`dist/`, so build before running one by hand:

```bash
npm run build && node --no-node-snapshot --test test/node.test.mts
```

The example renders go to `out/`; open them to see what changed.

## Submitting Changes

1. Fork the repository and create a branch from `main`.
2. Make your changes — keep commits focused and atomic.
3. Run `npm run lint`, `npm run typecheck` and `npm test` and verify they
   pass.
4. Open a pull request with a clear description of what you changed and why.

## Where Things Live

- `src/core/`: shared by Node and the browser, no native dependencies.
  `compile.ts` checks a script's shape and rewrites it for the sandbox,
  `replay.ts` validates and replays drawing operations, `check.ts` is the
  check without running.
- `src/api/v<n>/`: one folder per script API version, with the prelude that
  runs inside the sandbox.
- `src/node/` contains the CLI, EXIF handling and assets. `supervisor.ts`
  starts `renderer.ts` for each photo and checks its response through
  `protocol.ts`. Both direct and supervised jobs use the same isolated-vm
  engine in `run.ts`.
- `src/browser/`: `renderShader`, the Worker and the `ctx.filter` fallback.
- The root `package.json` publishes the Node library and CLI.
  `packages/browser/build.mjs` stages the dependency-free browser module,
  declarations, presets, README and notices in `dist/browser-package/`.
  The root version and script API exports drive both packages. Run
  `npm run test:package` after changing either package's contents.
- `types/v1.d.ts` and `SCRIPT_API.md`: what script authors see, as types and
  as prose.
- `presets/`: the built-in scripts (`--preset`, `--init`); keep each one's
  first comment clause a short description, and make it work with no
  extra fonts or stickers.
- `test/scripts/`: the other example scripts. Both folders run in both
  runners.
- `skills/p6a-shader/`: the agent skill.

## Rules

- **The sandbox boundary.** A script gets only what the prelude gives it.
  Never pass host objects, functions or references into the sandbox; data
  crosses as JSON or copied buffers.
- **Every new `ctx` method or property** is validated in `src/core/replay.ts`
  (type, range, allowlist) and comes with a test that tries to abuse it.
- **Keep three files in step:** `src/core/replay.ts` (what is allowed),
  `types/v1.d.ts` (what is typed) and `SCRIPT_API.md` (what is documented).
  Copy the last two into `skills/p6a-shader/references/`; the tests fail
  when the copies drift.
- **Both runners.** A change to the prelude or the replayer must pass the
  browser suite too, which compares its pixels with the server's.
- **One drawing call stays cheap.** The time limit is checked between
  drawing calls, so `DRAW_RULES` in `src/core/replay.ts` bounds what one call
  may cost (filter functions, blurs, shadow with filter); with them the
  slowest call is about 3.5 s on 64 MP. A change to them, or a new costly
  drawing feature, is measured again on a 64 MP canvas, and that figure is
  updated in `SCRIPT_API.md`, `README.md` and `SECURITY.md`.
- **Keep native rendering in the child by default.** The supervisor and
  CLI must load without native modules. A failed child fails the job. Only
  `runShaderDirect()` and `--direct` opt out of supervision. Test both paths
  and keep the script sandbox identical.
- **Say what the limits are, no more.** The README's "Running untrusted
  scripts" is the one place that says what the sandbox and its limits
  promise; `SECURITY.md` follows it. Its memory figures (the CLI's peak
  memory on 12 and 48 MP photos) are measured again when a change touches
  the image limits, decoding or drawing.
- **No breaking changes to a script API version.** A different
  `edit()`/`size()` signature, a removed or renamed input field or a changed
  `meta` shape is a new version (`src/api/v2/`, `types/v2.d.ts`, a `./v2`
  export), and old scripts keep working. Adding a `ctx` method, an input
  field or a `meta` field is fine.
- **No new script globals.** Everything a script gets is in its input object
  or a standard JavaScript global.
- **Errors** are `ScriptError` with one of the codes in `src/core/errors.ts`,
  and their lines point into the script as written. `BAD_INPUT` and `ERROR` indicate
  input and renderer failures respectively.
- **Dependencies** are pinned to exact versions. Code the browser build
  bundles gets its license into `dist/THIRD_PARTY_LICENSES.txt`
  automatically; the build fails for a package without a license file.

## Reporting Issues

Please use the GitHub issue tracker. Bug reports are most useful when they include:

- The version of `p6a-shader` and of Node, and your operating system
- The smallest script that shows the problem
- The photo, or a description of it if you cannot share it (size, format,
  camera)
- The exact command or call, and the full output, including the JSON error

Security issues, especially anything that gets a script out of its sandbox,
go through [SECURITY.md](SECURITY.md) instead.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
