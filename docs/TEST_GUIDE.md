# Writing Tests from Recordings

Guidelines for generating production-quality Playwright tests from AI-Ready PW Codegen recordings.

> See [DATA_FORMAT.md](DATA_FORMAT.md) for archive structure and data format.

## Language

Use the programming language that dominates the provided context or test system files. If unclear — ask which stack to use.

## Task

1. **Goal** — take it from `SESSION.md`. If it is not specified, ask the user what the test must verify.
2. **Scenario** — list the recorded steps in plain words. Mark what looks accidental (stray clicks, repeated input, hovers, corrections) and what is unclear. Wait for the user to confirm.
3. **Generate** — write a test that reproduces the confirmed scenario and verifies the goal. Assertions recorded by the user are mandatory; if you add your own, base them on what the recording shows after the action and say which ones you added.
4. **Check** — type-check the test. Run it only if the user wants it and the app is available.

The recording is the only source of truth about the app: don't open or explore the site, and don't invent steps or locators. If a step fails or data is missing, ask the user to record it again instead of looking for a workaround on the site.

## Architecture (POM)

If the recording is part of an existing test system, don't write a "test in a vacuum":

- Build a Page Object Model (POM) following the conventions and structure of that system.
- Extract selectors into class properties, prioritizing stable locators (`data-testid`, role-based).

## Code Requirements

- **Style**: Clean, readable, maintainable code.
- **Conciseness**: Avoid redundant checks, over-engineered types, and verbose constructs.
- **Comments**: Add short one-line comments for key actions. Write comments in the same language the user is communicating in.

## Selector Strategy

Every action already carries a `selectors` object with pre-computed candidates — pick from it instead of deriving locators from the DOM. Priority order:

| `selectors` field | Playwright code |
|-------------------|-----------------|
| `testId` | `page.getByTestId('submit-btn')` — always prefer |
| `role` | `page.getByRole('button', { name: 'Submit' })` |
| `label` / `placeholder` / `text` | `page.getByLabel('Email')`, `page.getByPlaceholder('...')`, `page.getByText('...')` |
| `css` | `page.locator('[aria-label="Close"]')` — last resort |
| `xpath` | avoid; use only when nothing else identifies the element |

`selectors.codegen` is what Playwright's recorder produced — a working fallback, but usually less stable than the candidates above.

If a candidate is not unique on the page, scope it via `target.ancestors` (e.g. `page.getByRole('form', { name: 'Checkout' }).getByRole('button', { name: 'Pay' })`) instead of falling back to XPath.

## iframes

If an action has a `frame` field, the element lives inside an iframe — wrap the locator in `frameLocator` for each entry of `frame.path`:

```ts
// frame: { path: ["iframe#checkout"], url: "https://pay.example.com/form" }
await page.frameLocator('iframe#checkout').getByRole('button', { name: 'Pay' }).click();
```

Actions without a `frame` field belong to the top-level page.

## Action Mapping

| Recording | Playwright Code |
|-----------|----------------|
| `navigate` | `await page.goto('url')` |
| `click` | `await page.getByRole('button', { name: '...' }).click()` |
| `fill` | `await page.getByRole('textbox', { name: '...' }).fill('value')` |
| `press` | `await page.keyboard.press('Enter')` |
| `select` | `await page.getByRole('combobox', { name: '...' }).selectOption('value')` — values from `action.options` |
| `check` | `await page.getByRole('checkbox', { name: '...' }).check()` |
| `uncheck` | `await page.getByRole('checkbox', { name: '...' }).uncheck()` |
| `hover` | `await page.getByRole('link', { name: '...' }).hover()` |
| `setInputFiles` | `await page.getByLabel('...').setInputFiles('file.pdf')` — `action.files` are file names only; ask where the fixtures live |
| `openPage` / `closePage` | New tab / tab closed — use `context.waitForEvent('page')` around the action that opened it |
| `assertVisible` | `await expect(page.locator('...')).toBeVisible()` |
| `assertText` | `toContainText(value)` if `action.substring`, else `toHaveText(value)` |
| `assertValue` | `toHaveValue(value)`, or `toBeEmpty()` if `value` is empty |
| `assertChecked` | `toBeChecked()` / `not.toBeChecked()` by `action.checked` |
| `assertSnapshot` | `toMatchAriaSnapshot(action.ariaSnapshot)` |

Assertions (`assert*`) were added deliberately by the person recording — keep all of them in the test.

## Code Template

```ts
import { test, expect } from '@playwright/test';

test.describe('User flow: [describe based on actions]', () => {
  test('should [expected behavior]', async ({ page }) => {
    await page.goto('start-url-from-metadata');

    await test.step('Fill login form', async () => {
      await page.getByLabel('Email').fill('user@example.com');
      await page.getByLabel('Password').fill(process.env.USER_PASSWORD!); // never hardcode passwords
      await page.getByRole('button', { name: 'Sign in' }).click();
    });

    await test.step('Verify dashboard loaded', async () => {
      await expect(page).toHaveURL(/dashboard/);
      await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
    });
  });
});
```

## Waiting for a request

`networkRequests` lists requests that completed since the previous action, so a request triggered by a click is often listed in the **next** action. It tells you what the app sends, not what the test must wait for.

```ts
// Right: the wait is registered before the click, the response can't be missed
const responsePromise = page.waitForResponse((r) => r.url().includes('/api/data'));
await page.getByRole('button', { name: 'Load' }).click();
await responsePromise;

// Wrong: the response may have already arrived — the test hangs until timeout
await page.getByRole('button', { name: 'Load' }).click();
await page.waitForResponse((r) => r.url().includes('/api/data'));
```

## Guidelines

- Use `@playwright/test` with `test.describe` and `test.step`
- Convert codegen selectors to stable ones (data-testid, role-based)
- Add assertions after navigations: `await expect(page).toHaveURL(...)`
- Skip redundant SPA navigations that are side effects of clicks
- Merge consecutive `fill` + `press(Enter)` into logical steps
- Check `consoleLogs` for errors that might indicate test-relevant failures
- Wait for what the user sees (`await expect(locator).toBeVisible()`), never for a fixed time. If the test has to wait for a request, start waiting **before** the action — see [Waiting for a request](#waiting-for-a-request)
- Response bodies in `networkRequests` show what the app expects — useful for `page.route()` mocks
- `target.state` tells you what to assert after an action (`checked`, `enabled`, `focused`); a `target.missing: true` means the element was not resolved at capture time — rely on the accessibility tree or DOM snapshot for that step
- Actions with `target.secret: true` are password inputs with the value masked as `***` — read the password from an environment variable or the test system's config (e.g. `process.env.USER_PASSWORD`), never hardcode `***`
- Check `SESSION.md` for viewport size — if it is marked `(fixed)`, add `test.use({ viewport: {...} })` only if it differs from Playwright's default 1280x720 and from the viewport in the project's `playwright.config`; a non-fixed viewport is just the recorder's window size — do not pin it
