# AI-Ready PW Codegen

[![npm version](https://img.shields.io/npm/v/ai-ready-pw-codegen)](https://www.npmjs.com/package/ai-ready-pw-codegen)
[![playwright](https://img.shields.io/badge/playwright-1.59.1%20–%201.66-45ba4b)](https://playwright.dev/)
[![license](https://img.shields.io/npm/l/ai-ready-pw-codegen)](https://github.com/winst0niuss/ai-ready-pw-codegen/blob/main/LICENSE)

<br>

**AI-Ready PW Codegen** is an offline Playwright recorder. It captures every user action alongside its **accessibility tree**, **cleaned DOM**, **screenshots**, **console logs**, and **XHR/fetch requests**, then packages everything into a structured archive for AI-powered test generation.

<br>

<p align="center">
  <img src="architecture.png" alt="AI-Ready PW Codegen Architecture" width="100%">
</p>

<p align="center">
  <i>Record on any machine. Generate tests with AI later.</i>
</p>

<br>

## Quick Start

```bash
npm install -g ai-ready-pw-codegen
ai-ready-pw-codegen https://your-app.com
```

Requires Node.js 18+. A Chromium browser opens with Playwright's recorder UI. Interact with the page, then close the browser (or press Ctrl+C) — the recording is archived automatically.

```
🎭 AI-Ready PW Codegen
🧩 Playwright 1.59.1 (/path/to/your-project/node_modules/playwright)
🌐 URL: https://your-app.com
📂 Output: /path/to/your-project/recordings/test-2026-03-23T15-08-06-123Z-a1b2c3

🔴 Recording... Close the browser to stop.
[001] navigate   → https://your-app.com
[002] click      → button "Sign in"
[003] fill       → textbox "Email" = "user@example.com"
[004] fill       → textbox "Password" = "***"
[005] click      → button "Submit"

🎬 Recorded 5 actions
📦 Archive: /path/to/your-project/recordings/test-2026-03-23T15-08-06-123Z-a1b2c3.zip
✨ Done! Send the archive to AI for analysis. 🤖
```

## Why?

**Problem:** AI tools (Claude Code, Cursor, Gemini CLI) can generate tests, but they need page context — DOM structure, accessibility tree, selectors. Getting this context manually is tedious.

**Solution:** Record once, capture everything, send to AI. Works offline — no AI connection needed during recording.

What gets captured per action:
- Target element snapshot (tag, ARIA role, accessible name, state, bounding box, computed style, ancestors)
- Selector candidates (testId, role+name, label, text, placeholder, CSS, XPath) for robust test generation
- Frame context for actions inside iframes (framePath, frame URL)
- Accessibility tree (roles, names, states)
- Cleaned DOM (test-relevant attributes only, max depth 30)
- Screenshot
- Console messages and uncaught page errors
- XHR/fetch requests with text/JSON bodies (responses over 10,000 characters are dropped, only their size is kept)
- Full codegen data (selector, position, modifiers, generated code)

## CLI Options

```
ai-ready-pw-codegen <URL> [options]

  --goal <text>        What the test must verify — passed to the AI in SESSION.md
  --no-screenshots     Disable screenshots
  --no-archive         Skip .zip creation
  --keep-dir           Keep the recording folder next to the .zip (default: removed after zipping)
  --no-console         Disable console log capture
  --no-network         Disable XHR/fetch network capture
  --har                Also write a full network.har (all resources) for manual analysis
  --max-actions <N>    Stop after N actions
  --output-dir <path>  Output directory (default: ./recordings)
  --viewport-size=W,H  Fixed viewport size (default: maximized window, viewport fits the screen)
  --channel <name>     Use an installed browser: chrome, msedge, chrome-beta, ... (default: Playwright Chromium,
                       falling back to installed Chrome, then Edge, if it is not downloaded)
  --jpeg [quality]     JPEG screenshot quality (default: 80). JPEG is the default format; use --no-screenshots to disable
  --help, -h           Show help
  --version, -v        Show version
```

URL protocol is auto-detected: tries `http://` first, falls back to `https://`. Explicit protocol (`http://...` or `https://...`) is used as-is.

## Output

```
recordings/test-YYYY-MM-DDTHH-mm-ss-sssZ-xxxxxx/
├── SESSION.md              # AI reads this first — goal, rules, session metadata
├── DATA_FORMAT.md          # Data format reference
├── TEST_GUIDE.md           # Test generation guidelines
├── actions.jsonl           # One action per line — primary data
├── snapshots.jsonl         # Cleaned DOM per action — read on demand
├── screenshots/
│   ├── 001-navigate.jpg    # JPEG by default (use --jpeg [quality] to tune, default quality: 80)
│   └── 002-click.jpg
└── network.har             # Only with --har — full network dump for manual analysis
```

Unless `--no-archive` is passed, this directory is zipped to `recordings/test-….zip` and then removed (add `--keep-dir` to keep both). If the archive turns out incomplete, the directory is kept instead — you never end up without a copy.

### Passwords and sensitive data

Whatever is typed into a password field (`type="password"`, also after a "show password" toggle) is replaced with `***` in actions, generated code, page URLs, snapshots, console logs and XHR/fetch data.

**Not masked — check before sharing a recording:**

- `network.har` (`--har`) is a raw dump with cookies, tokens and passwords
- Screenshots: a password revealed with a "show password" toggle is visible in the picture
- Tokens, emails, personal data and anything else that was not typed into a password field
- In console logs and requests: passwords shorter than 4 characters, and the first 1–3 characters if the app logs or sends the password on every keystroke

If a login is the beginning of the password (`admin` / `admin123`), it is masked in console logs and requests too.

### actions.jsonl

```json
{
  "index": 2,
  "timestamp": "2026-04-11T15:08:07.123Z",
  "url": "https://your-app.com/dashboard",
  "action": {
    "type": "click",
    "selector": "[data-testid=\"submit-btn\"]",
    "codegenCode": "await page.getByTestId('submit-btn').click()",
    "position": { "x": 150, "y": 320 },
    "button": "left"
  },
  "target": {
    "tagName": "BUTTON",
    "role": "button",
    "accessibleName": "Submit",
    "attributes": { "data-testid": "submit-btn", "type": "submit" },
    "boundingBox": { "x": 140, "y": 310, "width": 80, "height": 32 },
    "inViewport": true,
    "state": { "visible": true, "enabled": true, "focused": false }
  },
  "selectors": {
    "codegen": "[data-testid=\"submit-btn\"]",
    "testId": "submit-btn",
    "role": { "role": "button", "name": "Submit" },
    "css": "button#submit-btn"
  },
  "frame": { "path": ["iframe#checkout"], "url": "https://pay.example.com/form" },
  "accessibilityTree": { "ariaSnapshot": "- main:\n  - button \"Submit\"" },
  "screenshotFile": "screenshots/002-click.jpg",
  "consoleLogs": [
    { "level": "error", "text": "Failed to fetch /api/data", "timestamp": "..." }
  ],
  "networkRequests": [
    {
      "url": "https://your-app.com/api/data",
      "method": "GET",
      "status": 200,
      "duration": 120,
      "timestamp": "...",
      "responseBody": { "ok": true }
    }
  ]
}
```

`target`/`selectors` are captured for every action with a selector (skipped for `navigate`). `frame` is present only for actions inside iframes.

### snapshots.jsonl

DOM snapshots are large — separated from actions to save AI context window. Each line: `{"index": 2, "cleanedDom": "<body>...</body>"}`. Read only when accessibility tree lacks details about DOM hierarchy or test attributes.

## Using with AI

You walk through the scenario, the AI writes the test from the recording without exploring the site.

### With the skill (Claude Code and other agents that support `SKILL.md`)

Install the package and copy the skill once (Claude Code reads `~/.claude/skills`; for another agent use its skills folder):

```bash
npm install -g ai-ready-pw-codegen@latest
mkdir -p ~/.claude/skills
cp -R "$(npm root -g)/ai-ready-pw-codegen/skills/record-test" ~/.claude/skills/
```

Then ask: *"I'll record the login scenario on https://your-app.com myself, write a test from it"*, or type `/record-test`. The agent starts the recorder, waits until you close the browser, shows you the steps it saw and writes the test after you confirm.

### Without the skill

```bash
ai-ready-pw-codegen https://your-app.com --keep-dir --goal "User can log in and sees the dashboard"
```

1. Walk through the scenario. Use the recorder toolbar to add assertions for what the test must check.
2. Close the browser and copy the path printed after `📂 Folder:`.
3. Tell the AI: `Read SESSION.md in <recording folder> and follow it.`

`SESSION.md` has the goal and the order of work; [DATA_FORMAT.md](docs/DATA_FORMAT.md) and [TEST_GUIDE.md](docs/TEST_GUIDE.md) are included in every recording. Sending it to another machine or a web chat? Use the `.zip`.

## How It Works

1. Launches headed Chromium with Playwright's built-in codegen recorder UI
2. Hooks into codegen events (`actionAdded`/`actionUpdated`) via Playwright's internal recorder API (`_enableRecorder`, since 1.64 `_startRecording`)
3. On each action: captures accessibility tree + cleaned DOM + screenshot + console logs + XHR/fetch requests + target element snapshot with selector candidates
4. Walks `framePath` for actions inside iframes — target element, DOM snapshot and selectors are captured from the correct frame
5. Writes each action to `actions.jsonl`/`snapshots.jsonl` immediately — a crash costs at most the last action, not the session
6. When the browser is closed, on Ctrl+C or at `--max-actions`: generates `SESSION.md`, copies the docs and archives everything into `.zip`

Uses Playwright internal API (underscore-prefixed). Works with Playwright 1.59.1 – 1.66 (verified on 1.59.1, 1.63.0, 1.64.0 and 1.66.0); newer versions may change the internal API. If the recorder is started inside a project that has its own `playwright`, that version is used — together with the browsers already installed for it, so nothing is downloaded or changed. Otherwise the bundled Playwright is used. If Chromium for that version is not downloaded, the installed Google Chrome is used instead (then Microsoft Edge); pass `--channel chrome` / `--channel msedge` to always use an installed browser. If none is found, run `npx playwright@<version> install chromium` with the version printed in the error.

With Playwright ≥1.63 only one recorder UI can be attached to a browser context, so the separate Inspector window is not opened — use the in-page recorder toolbar; every action is still printed to the console.

## Limitations

- Chromium-based browsers only (Chromium, Chrome, Edge)
- Console logs and requests are captured only in the first tab; actions in popups and new tabs are still recorded with their snapshots
- If an iframe can't be resolved (e.g. it disappears right after the click), the DOM snapshot is taken from the main page; such an action has no `frame` field and usually `target.missing: true`
- A request is missing if its response body is still downloading when an action is processed (the recorder waits 0.5 s), or if no action follows the response — click something harmless before closing the browser

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `Chromium for Playwright X.Y.Z is not installed, and neither Google Chrome nor Microsoft Edge was found` | Install Google Chrome, or run the printed `npx playwright@X.Y.Z install chromium` — each Playwright version needs its own browser build, so a plain `npx playwright install` in another project may install a different one |
| `Playwright internal API _enableRecorder is not available` | Recorder 2.1.0 or older with Playwright 1.64+ — update the recorder to 2.2.0 |
| `Playwright internal recorder API is not available` | The project's Playwright is outside the supported range (1.59.1 – 1.66) — run the recorder outside that project to use the bundled version |
| Browser window doesn't fit the screen (e.g. over RDP) | Don't pass `--viewport-size` — by default the window is maximized and fits any screen. With a fixed size, pick one that fits, e.g. `--viewport-size=1024,640` |
| No Inspector window | Expected with Playwright ≥1.63 — use the in-page recorder toolbar |
| An old version runs after updating | See [Updating](#updating) below |

### Updating

`--version` prints the version of the copy that actually runs. If it is older than [the one on npm](https://www.npmjs.com/package/ai-ready-pw-codegen), find where the old copy comes from:

```bash
ai-ready-pw-codegen --version                # version that runs
npm view ai-ready-pw-codegen version         # latest version your registry knows
npm config get registry                      # registry npm uses here (a project .npmrc may override it)
npm ls ai-ready-pw-codegen                   # installed in the current project?
npm ls -g ai-ready-pw-codegen                # installed globally?
where ai-ready-pw-codegen                     # Windows: which executable runs (macOS/Linux: which)
```

**Installed in the project** — `npx ai-ready-pw-codegen` without a version runs the copy pinned in `package-lock.json`. Update it there:

```bash
npm i -D ai-ready-pw-codegen@latest
```

**Installed globally** — `npm uninstall` without `-g` doesn't touch it:

```bash
npm uninstall -g ai-ready-pw-codegen
npm i -g ai-ready-pw-codegen@latest
```

**Stale npx cache** — always pass a version to `npx`, or clear its cache (Windows: `%LocalAppData%\npm-cache\_npx`, macOS/Linux: `~/.npm/_npx`):

```bash
npx ai-ready-pw-codegen@latest <URL>
npm cache clean --force
```

**Corporate npm proxy (Nexus, Artifactory)** — if `npm config get registry` is not `https://registry.npmjs.org/` and `npm view` shows an old version, the proxy serves cached metadata (Nexus keeps it for 24 hours by default, "Metadata max age"). Either wait, ask the proxy admin to run "Invalidate cache" on the npm proxy repository, or run the recorder straight from the official registry:

```bash
npx --registry=https://registry.npmjs.org/ ai-ready-pw-codegen@latest <URL>
```

Don't install into the project with `--registry=https://registry.npmjs.org/` — `package-lock.json` would then point to npmjs.org, and installs on machines or CI without internet access would break.

## Development

```bash
git clone https://github.com/winst0niuss/ai-ready-pw-codegen.git
cd ai-ready-pw-codegen
npm install
npm run build          # Build to dist/
npx tsc --noEmit       # Type check
npm test               # Unit tests (Vitest)
npx ts-node src/main.ts https://example.com  # Run from source
```

## License

MIT
