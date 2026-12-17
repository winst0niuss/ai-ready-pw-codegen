import fs from 'fs';
import path from 'path';
import { SessionMetadata } from '../types';

export function writeAnalysisPrompt(outputDir: string, metadata: SessionMetadata, hasHar = false): void {
  const screenshotsConnector = hasHar ? '├──' : '└──';
  const harLine = hasHar
    ? '└── network.har             ← full HAR (all resources) for manual analysis — do NOT load into context\n'
    : '';
  const size = metadata.viewportSize
    ? `${metadata.viewportSize.width}x${metadata.viewportSize.height}`
    : 'unknown';
  const viewportLine = metadata.viewportFixed
    ? `${size} (fixed)`
    : `${size} (browser window size, not fixed — do not pin it in tests)`;
  const goal = metadata.goal
    ? metadata.goal.split('\n').map((line) => `> ${line}`).join('\n')
    : 'Not specified — ask the user what the test must verify before writing it.';
  const prompt = `# Recorded Scenario → Playwright Test

A person walked through a scenario in the browser. Turn the recording into one Playwright test.

## Goal of the Test

${goal}

## Steps

1. **Read the recording.** \`DATA_FORMAT.md\` has a command that prints a compact list of actions; look up details by action \`index\`. Done when you can say what happened in every action.
2. **Show the scenario.** List the steps in plain words. Mark the ones that look accidental (stray clicks, corrections, repeated input) and the ones you can't explain. Wait for the user to confirm; if nobody can answer, continue and list your assumptions.
3. **Write the test.** Read \`TEST_GUIDE.md\` first. Follow the language, structure and page objects of the user's test project; without one, write a standalone \`@playwright/test\` file in TypeScript. Done when every confirmed step is in the test, every recorded \`assert*\` is kept and the goal is verified.
4. **Check it.** Use the project's type check and linter. Run the test if the user wants it and the app is available. Tell the user what you ran, which assertions you added yourself and what you assumed.

**The recording is the only source of truth about the app.** Every step, locator and expected result comes from it. If something is missing or a step fails, ask the user to explain it or to record that part again — the site itself stays unexplored.

## Session Info
- **URL:** ${metadata.startUrl}
- **Actions:** ${metadata.totalActions}
- **Viewport:** ${viewportLine}
- **Browser:** ${metadata.browserType}
- **Started:** ${metadata.startedAt}
- **Ended:** ${metadata.endedAt}

## Files

\`\`\`
├── SESSION.md              ← you are here
├── DATA_FORMAT.md          ← fields and how to read a large recording
├── TEST_GUIDE.md           ← locators, waits, passwords: read before writing the test
├── actions.jsonl           ← all actions, one JSON per line (can be very large)
├── snapshots.jsonl         ← cleaned DOM per action
${screenshotsConnector} screenshots/             ← JPEG screenshots, named by action index
${harLine}\`\`\`
`;

  fs.writeFileSync(path.join(outputDir, 'SESSION.md'), prompt, 'utf-8');
}
