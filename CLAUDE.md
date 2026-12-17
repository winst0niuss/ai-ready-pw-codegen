# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is

**AI-Ready PW Codegen** (npm: `ai-ready-pw-codegen`) — an offline Playwright recorder. It runs Playwright's built-in codegen UI and, for every recorded action, captures the target element, selector candidates, accessibility tree, cleaned DOM, screenshot, console logs and XHR/fetch requests. Output is a folder/zip meant to be handed to an AI later for test generation.

## Commands

```bash
npx ts-node src/main.ts <URL> [options]   # run from source (same as npm start -- / npm run record --)
npx ts-node src/main.ts --help            # list CLI flags
npx tsc --noEmit                          # type check
npm test                                  # all unit tests (Vitest, not Jest)
npx vitest run src/__tests__/jsonl-writer.test.ts   # single file
npx vitest run -t "<test name>"                     # single test by name
npm run build                             # compile to dist/
```

CI (`.github/workflows/ci.yml`, Node 20): `npm ci` → `npx tsc --noEmit` → `npm test`. There is no ESLint/Prettier in this repo — `tsc --noEmit` is the only static check.

Recordings go to `./recordings/` by default (gitignored). The repo is public: never commit recordings, local paths or personal data.

Release: `bin` → `dist/main.js`, `prepublishOnly` builds. User-visible changes get a separate `chore: bump version to X.Y.Z` commit.

## Architecture

**Flow:** `main.ts` (CLI parse → load Playwright → launch headed Chromium → `Recorder.start()` → `finalize()`) → `recorder.ts` (codegen hooks + per-action capture) → `utils/` (writers, archive, SESSION.md) and `snapshot/` (code that runs in the page).

### Playwright internals — the fragile part

- Actions come from an **internal**, untyped API, wrapped in `utils/codegen-recorder.ts`: `context._enableRecorder(..., { actionAdded, actionUpdated })` with `recorderMode: 'api'` up to 1.63, `context._startRecording({ language }, sink)` since 1.64 (the old one was removed). The API is picked by presence, not by version.
- **Playwright is loaded at runtime** through `utils/playwright-loader.ts`: the `playwright` from the user's cwd project is preferred (so its installed browsers match), falling back to the bundled one. Import `playwright` only as `import type`; never import it for values directly.
- **Browser launch** (`utils/browser-launcher.ts`): `--channel` launches only that installed browser; otherwise Playwright's Chromium, and if it is not downloaded for the loaded version — installed Chrome, then Edge.
- **Version differences** (supported `>=1.59.1 <1.67.0`, verified on 1.59.1, 1.63.0, 1.64.0 and 1.66.0; raise the upper bound only after a live check on the new version — a fresh install takes the newest one, not the one in `package-lock.json`):
  - ≤1.62 sends `{ frame, action }`; 1.63+ sends a bare action with iframes embedded in the selector via ` >> internal:control=enter-frame >> `. `utils/codegen-data.ts::normalizeCodegenData` converts both to one shape.
  - Since 1.63 a context holds one recorder app, so the separate Inspector window is skipped (`supportsInspectorWithApi` → `options.inspectorWindow`).

### Per-action pipeline (`recorder.ts`)

- Actions are processed **sequentially** through the `actionQueue` promise chain. Every link has its own `.catch` — without it one failure silently drops all later actions.
- `actionUpdated` (codegen merging keystrokes into one `fill`) **overwrites the last action index** rather than creating a new one; the console progress line is also rewritten in place.
- Iframe actions: `resolveFrame` walks `framePath` to the real `Frame`; target/DOM capture run there, the a11y tree always from `page`. Any failure falls back to `page`.
- Each capture is wrapped in `withTimeout(..., CAPTURE_TIMEOUT_MS)`. Capture failures never block recording — the action is written with an error placeholder and marked yellow in the console.
- Console logs and network responses accumulate between actions and are attached to the **next** processed action. They are listened to only on the first tab (`this.page`) — popups and new tabs are not captured.
- `actionUpdated` rewrites the whole line, so logs and requests are kept per action (`actionConsoleLogs`, `actionNetworkRequests`) and reset only when the index changes. Repeated console messages are collapsed on write, after masking (`collapseConsoleLogs`).
- **Password masking** (`utils/secrets.ts`): the queue can lag seconds behind the user, so secrets are not taken from it. An init script reports password-field values at input time via `exposeBinding` to `SecretRedactor`, which scrubs every string written to disk (action, target, a11y, DOM, console, network). Partially typed values often equal ordinary words (`admin` from `admin123`, `password` from `password1`), so they are scrubbed only in console/network (`redactTelemetry`, 4+ chars, whole words) and as a textbox value in `ariaSnapshot` — never in DOM or target, or `type="password"` turns into `type="***"`. Page and frame URLs go through `redactUrl` (query and hash only, or `/admin` breaks). `network.har` is not scrubbed.

### Output durability

- `JsonlWriter` appends each line immediately and buffers only the last one so `actionUpdated` can still overwrite it. A crash loses at most one action; an update for an already-flushed line is counted as a "stale update".
- DOM snapshots go to a separate `snapshots.jsonl` to keep `actions.jsonl` small for AI context.
- Shutdown can be triggered by context/page close, browser disconnect, SIGINT, SIGTERM or `--max-actions`; `finalize()` in `main.ts` is guarded by a flag and has a hard 10s timeout (queue drain: 5s).
- With `--har`, the context must be closed before archiving (Playwright flushes HAR only on close).
- The recording dir is deleted after zipping **only** if the archive has bytes and no warnings, and `--keep-dir` is not set.

### Docs shipped to users

`docs/DATA_FORMAT.md` and `docs/TEST_GUIDE.md` are copied into every recording (`copyDocsToOutput`, resolved relative to `dist/`/`src/`) and `SESSION.md` is generated by `utils/analysis-prompt.ts`. Changing the output format means updating these docs and `types.ts` together. Each rule for the AI lives in one place: the goal and order of work in `SESSION.md`, what isn't obvious about test code in `TEST_GUIDE.md`, fields in `DATA_FORMAT.md`. `skills/record-test` only starts the recorder, waits for the user and hands over to `SESSION.md`; it relies on `--keep-dir`, `--goal` and the `📂 Folder:` line, so changing those means changing the skill.

## Testing

- Tests live in `src/__tests__/`, default environment `node`. Add `// @vitest-environment jsdom` for in-browser code (e.g. `dom-cleaner.test.ts`).
- Unit tests cover pure utilities, snapshot helpers and `Recorder` telemetry (`recorder-telemetry.test.ts` drives it with fake `page`/`context`). Everything else in `main.ts`/`recorder.ts` needs a live browser — verify recorder changes manually with `npx ts-node src/main.ts <URL>`.
- **Live check without manual clicks:** a throwaway script (keep it outside the repo) serves a test page via `http.createServer`, creates `new Recorder(context, page, url, { inspectorWindow: false, screenshots: false, ... })` on headless Chromium and drives it with `page.click`/`keyboard.type` — codegen records these as user actions. Then `recorder.finalize()` and inspect `actions.jsonl`/`snapshots.jsonl`. Run from the repo root: `TS_NODE_PROJECT=tsconfig.json NODE_PATH=$PWD/node_modules npx ts-node --transpile-only -O '{"rootDir":"/"}' <script.ts>`.
  - Typing without delays makes the queue lag by seconds — a useful stress mode (it exposed password leaks via `ariaSnapshot` and telemetry loss on `actionUpdated`).
  - `page.setInputFiles` is recorded by codegen as `fill` with `C:\fakepath\…`; real file uploads can't be reproduced this way.
- `snapshot/*` functions are passed to `page.evaluate()` — they must be self-contained (no closures over Node-side imports).
