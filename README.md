<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/forkful-logo-on-dark.svg">
    <img src="assets/brand/forkful-logo.svg" alt="Forkful" width="280">
  </picture>
</p>

<p align="center"><b>Log a meal with a photo.</b><br>Forkful estimates what's on your plate from a photo or a quick sentence, lets you adjust it, and shows your day and week at a glance. No targets, no judgement. It's a web app for your phone that uses your own AI key, and you host it.</p>

<p align="center">
  <a href="https://amancollective.github.io/forkful/app/"><b>Try the demo</b></a> ·
  <a href="#install-it">Install it</a> ·
  <a href="#how-the-estimates-work">How the estimates work</a> ·
  <a href="#what-it-isnt">What it isn't</a>
</p>

![Forkful on two phones. On the left, today's page: about 1,076 kcal from three meals, with protein, carbs and fat, and breakfast, lunch and a snack listed. On the right, a photo of chicken curry with rice and a side salad, estimated at 675 kcal, with a portion picker for each food.](docs/example.png)

## What it does

Keeping a food diary sounds simple until you're searching a database for "chicken curry, homemade", scrolling through six entries that look the same, and guessing at grams three times a day. That's the chore that makes people give up. Forkful does the estimating.

1. **Snap or say it.** Take a photo of your plate, or type what you ate the way you'd tell a friend: "two eggs on toast and a coffee with milk".
2. **Check the estimate.** Forkful lists each food with a portion, like "about 1 cup", and an estimate. Bigger bowl? Tap **1½**. Wrong food? Change its name, remove it, or add one.
3. **See your day and week.** Today's meals grouped as breakfast, lunch, dinner and snacks, with simple totals, and a week at a glance.

Also:

- **Choose your numbers.** Calories with protein, carbs and fat; calories only; or no numbers at all, if you'd rather just keep a diary of what you ate.
- **No targets, no verdicts.** Forkful never sets a goal, counts a streak or colours a number red. Every meal looks the same.
- **On your phone.** Add it to your home screen and it opens like an app. Photos are made smaller on the phone before they're sent, so logging stays quick on mobile data.
- **Your data.** Download every meal as a spreadsheet (CSV), any time. Delete a meal and its photo goes with it.

[Try the demo](https://amancollective.github.io/forkful/app/). It runs in your browser with a made-up week of meals. Nothing is sent anywhere. In the demo, estimates come from a small built-in list of common foods instead of an AI, so try something like "two eggs on toast and a coffee". Photos need your own key.

## What it isn't

- **It's estimates, not measurements.** Portions are hard to judge from a photo, and sauces, oil and butter are often hidden. An estimate can easily be off by a fifth or more. Every number in Forkful is marked as an estimate, and you can change it.
- **It isn't medical or nutrition advice.** If you have a health condition, or you're following a plan from a doctor or dietitian, follow their guidance.
- **It doesn't count for you.** It doesn't scan barcodes, look up packaged foods or sync with fitness apps. It's for one person, with one password.

If keeping track of food has started to feel stressful, you can turn the numbers off in **Settings**, or take a break from logging. Forkful will be here either way.

## Install it

**To try it on your own computer:** you need [Node.js](https://nodejs.org) 22 or newer. Forkful has no other dependencies.

```bash
git clone https://github.com/amancollective/forkful.git
cd forkful
npm start
```

Open [http://localhost:8080](http://localhost:8080), go to **Settings**, and add your AI key. Without a password Forkful only answers on that computer, so to use it from your phone, put it on a server.

**On Render:** fork this repository, then in [Render](https://render.com) choose **New**, then **Blueprint**, and pick your fork. You can leave `FORKFUL_AI_KEY` empty and add a key in the app later. Your meals and photos are kept on a disk, which needs one of Render's paid plans. Sign in with the `FORKFUL_PASSWORD` that Render made for you, under **Environment**.

**With Docker:**

```bash
docker build -t forkful .
docker run -d -p 8080:8080 -v forkful-data:/data \
  -e FORKFUL_PASSWORD='choose-a-long-password' \
  forkful
```

Put it behind your usual HTTPS proxy, and set `FORKFUL_TRUST_PROXY=1` if the proxy is on another machine.

**On your phone:** open your Forkful address in Safari or Chrome, sign in, and choose **Add to Home Screen** (in Safari's Share menu, or Chrome's menu).

## How the estimates work

Estimates need a key from [Anthropic](https://console.anthropic.com) (Claude) or [OpenAI](https://platform.openai.com), entered in **Settings** or set as `FORKFUL_AI_KEY`. The key stays on your server and never goes to the browser. Without a key, you can still add foods yourself, with calories if you know them.

- **What's sent.** For a photo, the photo (made smaller first, to 1280 pixels on its longest side) and any note you typed. For a sentence, just the sentence. Nothing else: not your other meals, not your name.
- **What the AI is asked.** To list each food with its portion in everyday measures and its estimated calories, protein, carbs and fat, to say when something was hard to tell, and never to comment on whether a meal is good or bad.
- **What it costs.** You pay the AI service for what you use. Each meal you log is one request. A photo costs more than a sentence.
- **Which model.** `claude-opus-5-5` on Claude, or `gpt-4.1-mini` on OpenAI, unless you name another model in Settings. `claude-haiku-5-5` costs less per meal.

Forkful checks every estimate before showing it: names are trimmed, missing or negative numbers become zero, and very large numbers are capped.

## Photos

Photos are kept with their meals in the data folder, so you can look back at them. If you'd rather not keep them, turn off **Keep photos with my meals** in Settings, and each photo is removed once the estimate is done. **Remove all photos** clears them all and keeps your meals. A photo you took but didn't save is removed within a day.

## Settings

| Setting | What it does |
| --- | --- |
| `FORKFUL_PASSWORD` | Your password. Needed on any server. Without it, Forkful only answers on the computer it runs on. |
| `FORKFUL_AI_KEY` | Optional. Your Claude or OpenAI key, instead of entering it in the app. |
| `FORKFUL_AI_PROVIDER` | `anthropic` (the default) or `openai`. |
| `FORKFUL_AI_MODEL` | Optional. A different model name. |
| `FORKFUL_SECRET` | Optional. Signs your sign-in cookie. Set a long random value so sign-ins survive restarts. |
| `FORKFUL_DATA_DIR` | Where everything is kept. Default `./data`. |
| `FORKFUL_TRUST_PROXY` | Set to `1` behind a proxy such as Render's. |
| `PORT`, `HOST` | Where to listen. Default `127.0.0.1:8080`; use `HOST=0.0.0.0` on a server. |

Everything is kept in the data folder: `forkful.json` (your meals), `photos/` and `config.json` (settings and your key, readable only by the account running Forkful). Back up that folder.

## Making changes

```bash
npm test        # estimates (with a pretend AI service), totals, photos, the server and the browser copy
npm run build   # copy src/ into site/shared/engine.js after you change it; the demo uses that copy
```

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Want help?

Forkful is made by **Aman Dudeja**. If you'd like it set up for you, get in touch at **[amandudeja.com](https://amandudeja.com)**.

## Licence

Forkful is released under the [MIT Licence](LICENSE). You can use it, change it and build on it, for free, for anything, including in your own products. We chose MIT because a simple, calm food diary is most useful when anyone can adapt it, for themselves, a clinic or another app.

The fonts are under the SIL Open Font Licence (see [site/fonts](site/fonts/README.md)). The demo's meals are made up, and its figures are rough. AI service names belong to their owners, and Forkful isn't connected with any of them. The Forkful name and logo identify this project; see [docs/brand.md](docs/brand.md) for how to use them.

## Contributing

Bug reports, ideas and fixes are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).
