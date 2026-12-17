---
name: record-test
description: Write a Playwright test from a scenario the user walks through in a recorded browser. Use when the user wants to show or record the steps themselves instead of having you explore the site, or gives you an ai-ready-pw-codegen recording (folder or .zip).
---

The user drives the browser; you work from the recording.

## 1. Agree on the goal

You need the URL and what the test must verify. Ask for whichever is missing.

The user already has a recording? Unpack a `.zip` into a new temporary folder and go to step 3.

## 2. Let the user record

Run in the background, from the root of the test project so that its Playwright is used:

```bash
npx ai-ready-pw-codegen@latest <URL> --keep-dir --goal "<what the test must verify>"
```

Tell the user: a browser is opening; walk through the scenario, add checks with the recorder toolbar, close the browser when done.

The command exits by itself after the browser is closed. Wait for that, however long it takes; until then the browser belongs to the user.

Done when the output has `📂 Folder: <path>`. Any other ending: show the user the last lines of the output and agree on what to do.

Recordings contain real page data. If `recordings/` is not ignored by git, offer to add it to `.gitignore`.

## 3. Write the test

Read `SESSION.md` in the recording folder and follow its steps to the end. The test project's own rules win over the general advice in the recording.

More than 30 actions and you can run subagents? Give step 1 of `SESSION.md` to a read-only one. Ask it to return every step in plain words, the best locator for it, the requests that matter and the unclear places, each with the action `index`.

## 4. If a step fails

Look for the cause in the recording first: the accessibility tree, the DOM and the screenshot of that action. If it isn't there, ask the user to record that part again (step 2).
