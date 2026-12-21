# Contributing to Forkful

Thanks for helping. Forkful is for people who want to notice what they eat without it taking over their day. Changes that keep it calm (estimates marked as estimates, no targets, no red numbers, no streaks) are the easiest to accept.

## Before you start

- **Bugs:** open an issue with the "Something's broken" form. Say what you did, what you expected and what you saw.
- **Ideas:** open an issue with the "Idea" form before writing code, so we can agree on the shape first.
- **Small fixes** (typos, docs, a clear bug) can go straight to a pull request.

## Working on the code

You need [Node.js](https://nodejs.org) 22 or newer. There's nothing to install from npm: Forkful uses only what comes with Node.

```bash
npm run dev     # the app at http://localhost:8080
npm test        # run the tests (they use a pretend AI service)
npm run build   # after changing src/, copy it into the demo's engine
```

How it fits together:

| Path | What it does |
| --- | --- |
| `server.mjs` | The HTTP routes: the app, its API, photo uploads and the AI estimate. |
| `src/meals.js` | Meals and items: checking an estimate, scaling portions, and the day and week totals. |
| `src/ai.js` | Asks Claude or OpenAI to estimate a meal from a photo or a sentence. |
| `src/store.js` | Meals, photos and settings, kept in the data folder. |
| `src/api.js` | The app's JSON API, shared by the server and the demo. |
| `site/app/` | The phone app. Also the demo. |
| `test/` | Tests using Node's built-in test runner and a pretend AI service. |

## Guidelines

- **Calm, not a verdict.** Every meal looks the same. No red numbers, no streaks, no targets, no weight.
- **Estimates say so.** Every number is marked as an estimate and is easy to change.
- **No dependencies.** The server uses only Node; the pages use only the browser.
- **Plain language.** Messages and docs are read by people who aren't developers. Say what to do, not what went wrong inside.
- Add or update tests with your change, and run `npm test` before opening a pull request.

## Pull requests

Keep each one to a single change, describe what someone would see before and after, and add a screenshot for anything visual.

By contributing, you agree that your contribution is licensed under the [MIT licence](LICENSE).

## Be kind

Assume good intent, keep feedback about the work, and help newcomers. Harassment of any kind isn't welcome here.
