// The iPhone check can start before the version it has to check exists: GitHub's Mac needs about 9 minutes to start its
// iPhone. Then EARLY_WAIT holds the number of the wait. Here the check waits for the word that the version is up, and
// makes sure, before and after looking, that the address serves exactly that version. No EARLY_WAIT: nothing to wait for.
//   node src/early.mjs wait    says go=yes or go=no (the build failed, nothing to check) as this step's output
//   node src/early.mjs same    fails when the address serves another version by now
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const SERVICE = 'https://scaile-engine.scaileflorida.workers.dev';
const LONGEST_MS = 25 * 60_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function json(url, get) {
  try {
    const r = await get(url, { signal: AbortSignal.timeout(15_000), headers: { 'Cache-Control': 'no-cache' } });
    return r.ok ? await r.json() : null;
  } catch {
    return null; // a hiccup: asked again
  }
}

/** True once the version is up, false when it never will be. Throws when nobody answers, so silence is never a pass. */
export async function versionIsUp({ engine, wait, get = fetch, pause = sleep, now = Date.now }) {
  if (!wait) return true;
  if (!/^[0-9a-f]{32}$/.test(wait)) throw new Error('EARLY_WAIT is not a wait number');
  for (const end = now() + LONGEST_MS; now() < end; await pause(5_000)) {
    const a = await json(`${SERVICE}/checks/early?wait=${wait}`, get);
    if (a?.state === 'stopped') return false;
    if (a?.state === 'ready' && a.version) {
      await sameVersion({ engine, wait, get, pause });
      return true;
    }
  }
  throw new Error('No word about the new version.');
}

/** Right after an upload the address can still answer with the version before it, so it gets two minutes. */
export async function sameVersion({ engine, wait, get = fetch, pause = sleep }) {
  if (!wait) return;
  for (let i = 0; i < 24; i++) {
    if (i) await pause(5_000);
    const told = await json(`${SERVICE}/checks/early?wait=${wait}`, get);
    const there = await json(`${engine}/checks/version`, get);
    if (told?.version && told.version === there?.version) return;
  }
  throw new Error("The address doesn't serve the version this check is for.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const o = { engine: (process.env.LIVE_ENGINE ?? '').replace(/\/+$/, ''), wait: process.env.EARLY_WAIT };
  const run = process.argv[2] === 'same'
    ? sameVersion(o)
    : versionIsUp(o).then((up) => {
      console.log(up ? 'The version is up.' : 'Its build stopped, so there is nothing to check.');
      if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `go=${up ? 'yes' : 'no'}\n`);
    });
  run.catch((e) => { console.log(`::error::${e.message}`); process.exit(1); });
}
