# Writing the Test

Reference for turning recorded actions into test code. The order of work is in `SESSION.md`, the fields are in `DATA_FORMAT.md`. Examples are in TypeScript; the same rules apply to Playwright for Python, Java and .NET.

## Locators

Pick from the action's `selectors`, first match wins:

1. `testId` → `getByTestId`
2. `role` → `getByRole` with the name
3. `label`, `placeholder`, `text` → `getByLabel`, `getByPlaceholder`, `getByText`
4. `codegen` — what Playwright itself recorded; works, but is often less stable
5. `css`, then `xpath` — only when nothing else identifies the element

If a page object already has this element, use it. If a locator matches several elements, scope it through `target.ancestors`:

```ts
page.getByRole('form', { name: 'Checkout' }).getByRole('button', { name: 'Pay' })
```

An action with `frame` happened inside an iframe — go through every entry of `frame.path`:

```ts
// frame: { path: ["iframe#checkout"] }
page.frameLocator('iframe#checkout').getByRole('button', { name: 'Pay' })
```

`target.missing: true` means the element was already gone when it was captured (typical for a button that closes a form). `selectors.codegen` is still valid; confirm it with the accessibility tree of the previous action.

## Actions that need care

| Recorded | In the test |
|----------|-------------|
| `click` right before `fill` on the same field | Only `fill` |
| `navigate` caused by a click | No `goto`; check the new page instead |
| `setInputFiles` | `action.files` has names only — ask where the files are |
| `openPage` | Start waiting for the page before the click that opens it: `context.waitForEvent('page')` |
| `assertText` | `toContainText` if `action.substring`, else `toHaveText` |
| `assertValue` | `toHaveValue`, or `toBeEmpty` for an empty value |
| `assertChecked` | `toBeChecked()` or `not.toBeChecked()` by `action.checked` |
| `assertSnapshot` | `toMatchAriaSnapshot(action.ariaSnapshot)` |

`assert*` actions were added by the user on purpose, so each one goes into the test. Base your own assertions on what the next action's accessibility tree shows.

## Passwords

`target.secret: true` marks a password field; its value is masked as `***`. Read the password the way the test project does, or from an environment variable:

```ts
await page.getByLabel('Password').fill(process.env.USER_PASSWORD!);
```

## Waits

Wait for what the user sees: `await expect(locator).toBeVisible()`. When the test has to wait for a request, start waiting **before** the action — afterwards the response may have already arrived and the test hangs:

```ts
const response = page.waitForResponse((r) => r.url().includes('/api/data'));
await page.getByRole('button', { name: 'Load' }).click();
await response;
```

## Viewport

Set it only if `SESSION.md` marks it `(fixed)` and it differs from the project's config. Otherwise it is just the size of the recorder's window.
