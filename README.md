# box-checker

A robot that checks a website chat box on every kind of screen before a new design goes live:
small and large phones, folding phones, tablets, laptops and big screens, in Chromium, WebKit
(Safari's engine) and Firefox, plus real iPhone Safari on a Mac (Apple's iOS Simulator).

For each screen it opens the website with the new design and checks that:
- the chat bubble shows, is fully on the screen, and is clear of the website's own buttons and bars;
- the chat opens, fits on the screen, and its message box is visible;
- text fields are big enough that phones don't zoom in;
- nothing sticks out sideways, and the page scrolls again after the chat closes;
- the chat bubble still shows after a visitor declines the website's cookies (when it has a cookie notice);
- it is readable and usable for everyone (automatic accessibility checks, axe-core, WCAG 2.2 AA);
- the chat box shows no errors.

It takes a picture of each screen and sends the pictures and results back for a person to review.

When the owners' Claude plan is connected, only Claude designs the box: it looks at pictures of the
website, picks the box's look, then judges pictures of its design on the 5 main screens (up to 3 rounds).
On a fix try it sees the screens that failed and fixes them. The service checks every answer.
- A call that fails is asked once more.
- If Claude still can't make the design, the job stops before the screens are checked, and the review page
  says "Claude couldn't finish" with the reason. Nothing changes on the website.
- If the plan's usage limit stops a call, the job waits and starts again by itself after the limit resets.

Before the plan is connected, the service's fixed rules make the design.

## Live iPhone check

A second, separate check (`Live iPhone check` in the Actions tab): the chat box as the live service serves it, on a
fictional sample website (Example Plumbing). Before a new version of the service goes live, the version gets a test
address first, this check runs against it, and the version goes live only if the run passes. It only opens and
closes the chat; it never sends a message. Two parts:

- **Every phone size (decides).** Every iPhone size from the X to today in Safari's engine, and every Android size
  from 2017 to today in Chrome's, including the browser's bars hiding and showing. It runs on Linux, which is always
  available.
- **Real iPhone Safari (extra).** Apple's iOS Simulator on GitHub's Intel Macs, the smallest and the largest iPhone, each on two
  Macs at the same time: the first to finish answers, so a Mac that breaks or hangs costs no time (Dec 30). A failure here stops the version too,
  but no Mac being free doesn't: the run says "wasn't checked this time" and still gives its answer.

It can also start before the new version is up, because a Mac needs about 9 minutes to start its iPhone: started with the
number of a wait (the `wait` box), the iPhones start at once, everything waits for the service's word that the version is
there, and only that exact version is checked (`src/early.mjs`). If the version never comes, the run ends without an answer.

## Parts

A third job (`Parts` in the Actions tab): one check of the service, split over ten computers so it is done sooner. What is
checked is private. Each computer proves who it is with GitHub's signed ID, gets its part of the work only then, runs it as
another user of that computer, and hands the result to the service. This page says only "Part 3 passed" or "failed": no
log, no saved file, no summary. `src/part.mjs` has the rules, and its tests keep them.

## Why this repository is public

GitHub runs public repositories' robots for free. Only the checking robot is here. The service it
works for, its data, its settings and every key stay private, somewhere else.

## Safety

| Risk | What stops it |
|---|---|
| Someone steals a password from here | There is none. Each run proves who it is with a short-lived ID that GitHub signs, and gets a key for one job, for 3 hours. |
| A copy (fork) of this repository pretends to be the robot | The service checks GitHub's signature, this repository's exact name and number, the `main` branch, this workflow file, and that a person or the service pressed "Run workflow". A copy fails every one. |
| A client's website shows in the public logs | The robot hides every form of the website address and the business name. GitHub masks them too. Pictures, colours, fonts and problem details never go in the log; they go to the private review page only. |
| A run keeps files with client data | It keeps none. No files are saved on GitHub. |
| A package or action is swapped for a bad one | Actions are pinned to exact versions by their full code fingerprint (commit), all made by GitHub. Packages are pinned to exact versions in `package-lock.json` and come from the npm registry only. Install scripts are turned off. The one exception is the `claude` command, installed only when the owners' plan is connected: from its own `designer/package-lock.json` (an exact version, every download checked against its sha512 fingerprint), with only its own install step, which copies its checked program into place. |
| A website's hidden text tells Claude what to do | Claude gets one tool, Read, limited to two folders: the job's pictures and the design instructions. It can't run commands, open web pages or read anything else. The service checks every answer: only the box's look can change, checked like any design. Anything else is refused, and the design isn't used. |
| The owners' Claude plan token leaks | It's a GitHub secret, given only to the step that runs the robot. The job key and GitHub's own keys are removed before Claude starts. What Claude sees and says goes to the private review page, never to the log. |
| The private work of `Parts` shows up here | It runs without any of GitHub's settings, as a user who can't reach them, and everything it says goes to a file for the service only. The robot prints fixed sentences, never an error's own words. |
| A stranger changes the robot | Only the owners can change `main` or press "Run workflow". Pull requests from strangers never run anything here. |
| The live iPhone check leaks something | It uses one setting, `LIVE_CHAT_KEY` (a secret, or the `chat_key` box when it starts): the public key of an Example test box (a chat box key is in every website's page anyway; it's still hidden in the log). The service address must be one of the owners' `workers.dev` addresses. The website is fictional. |
| A run reaches more than it needs | Each stage may only read this code and ask GitHub for its ID. Nothing else. |

## Run it by hand

On any computer with Node 22:

```bash
npm ci --ignore-scripts
npx playwright install chromium webkit firefox
DESIGN_ENGINE=https://ENGINE DESIGN_JOB=<job number> DESIGN_JOB_KEY=<key> npx tsx src/run.ts
```

The key comes from the private review page ("Get a key"). For Claude's design, also install the `claude`
command from its lockfile (`npm ci --prefix designer`, then put `designer/node_modules/.bin` first on your PATH)
and set `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`). Real iPhone Safari needs a Mac with Xcode:
`npx tsx src/iphone.ts` with the same three settings. The live iPhone check on a Mac:
`LIVE_CHAT_KEY=<an Example test box's key> npx tsx src/live-iphone.ts`; every phone size, on any computer: the same
with `LIVE_PHONES=sizes` (needs `npx playwright install chromium webkit`).

## Files

| File | What it does |
|---|---|
| `src/claim.ts` | Shows GitHub's signed ID to the service and gets the job's key. |
| `src/run.ts`, `src/runner.ts` | Reads the website, then checks every screen. |
| `src/claude.ts` | Runs Claude's design step (the `claude` command, Read only), one call at a time. |
| `designer/package.json`, `designer/package-lock.json` | The `claude` command's exact version, with a sha512 fingerprint for every download. |
| `src/devices.ts` | The list of screens. |
| `src/check.js`, `src/signals.js` | What runs inside the page: the checks, and reading the website's look. |
| `src/decline.ts` | Declines the website's cookies, then looks for the chat bubble again. |
| `src/iphone.ts`, `src/safari-stage.ts`, `src/simulator.ts` | Real iPhone Safari on a Mac. |
| `src/publiclog.ts` | Hides the website and business name in the public log. |
| `src/contract.ts` | The limits and shapes the service expects. |
| `src/live-iphone.ts`, `src/live-check.js`, `src/live-page.html` | The live iPhone check: the runner, what runs inside the page, and the fictional sample website. |
| `src/phone-sizes.ts` | The phone sizes the live check runs on, in Safari's and Chrome's engines. |
| `.github/workflows/check-box.yml` | The robot's run on GitHub. |
| `.github/workflows/live-iphone.yml` | The live iPhone check's run on GitHub. |

## Reporting a security problem

See [SECURITY.md](SECURITY.md).

## License

No license is granted. You may read the code here; all rights are reserved.
