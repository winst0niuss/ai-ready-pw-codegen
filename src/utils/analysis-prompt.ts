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
  const prompt = `# AI-Ready PW Codegen Recording

A person walked through a scenario in the browser. Your job is to turn this recording into a Playwright test.

## Goal of the Test

${goal}

## Rules

- **The recording is your only source of truth about the app.** Do not open or explore the site to find out how it works. Running the finished test is fine if the user wants it.
- **Do not invent** steps, locators or expected results. If the recording does not show something, ask the user, or ask to record that step again.
- **Show the scenario first.** List the steps you see in plain words and mark the ones that look accidental. Write the test after the user confirms; if nobody can answer, continue and list your assumptions.
- **Never hardcode passwords.** They are masked as \`***\`; read them from environment variables.

## Session Info
- **URL:** ${metadata.startUrl}
- **Actions:** ${metadata.totalActions}
- **Viewport:** ${viewportLine}
- **Browser:** ${metadata.browserType}
- **Started:** ${metadata.startedAt}
- **Ended:** ${metadata.endedAt}

## Archive Structure

\`\`\`
├── SESSION.md              ← you are here (session metadata)
├── DATA_FORMAT.md          ← data format reference
├── TEST_GUIDE.md           ← test generation guidelines
├── actions.jsonl           ← all actions, one JSON per line (can be large — see DATA_FORMAT.md)
├── snapshots.jsonl         ← cleaned DOM snapshots, one per line (read on demand)
${screenshotsConnector} screenshots/             ← JPEG screenshots matching action index
${harLine}\`\`\`

## Next Steps

1. Read \`DATA_FORMAT.md\` — the fields and the command that prints a compact list of actions
2. Run that command instead of reading \`actions.jsonl\` whole, then look up details by action \`index\`
3. Read \`TEST_GUIDE.md\` before writing the test (selector strategy, POM, waits, code template)
`;

  fs.writeFileSync(path.join(outputDir, 'SESSION.md'), prompt, 'utf-8');
}
