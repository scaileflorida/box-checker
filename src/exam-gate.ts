// The answer exam gate: before a new version of the service goes live, test that Bella still gives every
// business's typed prices right. The new version gets a test address first; this asks it to run the exam for
// each switched-on business and the practice business, one at a time, and fails if any has new wrong answers.
//
// No password of ours: GitHub gives this run a short-lived signed ID ("run N of bella-exam.yml, on main, of
// this repository"), and the service checks GitHub's signature and those facts. The ID is never printed.
// This repository is public, so its logs are public: only counts and ids are printed, never a reply or a price.
//   EXAM_ENGINE=https://TEST-ADDRESS EXAM_AUDIENCE=https://LIVE-ADDRESS npx tsx src/exam-gate.ts
// EXAM_AUDIENCE is the service's own address (the ID is made out to it); the test address serves the same service.
// Needs the workflow's "permissions: id-token: write".
import { fileURLToPath } from 'node:url';

type Gate = { versionId?: string; expected?: string[]; businessId?: string; ok?: boolean; passed?: number; total?: number; newFailures?: string[]; skipped?: string; error?: string };
const ADDRESS = /^https:\/\/[a-z0-9.-]+(:\d+)?$/i;
export const SAFE = /^[a-z0-9][a-z0-9:_-]{0,80}$/i;
// A question's id, as the service writes it: price:<price id>:<kind>:<language> (<chat or phone>).
const QUESTION = /^[a-z0-9][a-z0-9:_-]{0,80}( \((chat|phone|voice|sms)\))?$/i;

type Opts = { env?: NodeJS.ProcessEnv; fetch?: typeof fetch; log?: (s: string) => void };

/** Asks the service's exam address, with a fresh GitHub ID each time. Shared with src/phone-compare.ts. */
export function asker(engine: string, audience: string, o: Opts = {}) {
  const env = o.env ?? process.env;
  const f = o.fetch ?? fetch;
  const log = o.log ?? console.log;
  const base = engine.replace(/\/+$/, '');
  const aud = audience.replace(/\/+$/, '');
  if (!ADDRESS.test(base) || !ADDRESS.test(aud)) throw new Error('The service addresses must be https://host.');
  const idUrl = env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const idToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!idUrl || !idToken) throw new Error('No GitHub ID here: this runs on GitHub, in a workflow with "id-token: write".');
  // A fresh ID for each call: one business's exam can take minutes, and an ID lasts only a few.
  const id = async () => {
    const got = await f(`${idUrl}${idUrl.includes('?') ? '&' : '?'}audience=${encodeURIComponent(aud)}`, { headers: { Authorization: `Bearer ${idToken}`, Accept: 'application/json' } });
    if (!got.ok) throw new Error(`GitHub didn’t give an ID (${got.status}).`);
    const v = ((await got.json().catch(() => ({}))) as { value?: string }).value;
    if (!v) throw new Error('GitHub’s answer had no ID in it.');
    if (env.GITHUB_ACTIONS === 'true') log(`::add-mask::${v}`);
    return v;
  };
  return async <T = Gate>(body: Record<string, unknown>) => {
    const res = await f(`${base}/v1/exam/gate`, { method: 'POST', headers: { Authorization: `Bearer ${await id()}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
    const out = (await res.json().catch(() => ({}))) as T;
    return { status: res.status, out };
  };
}

export async function runGate(engine: string, audience: string, o: Opts = {}) {
  const log = o.log ?? console.log;
  const ask = asker(engine, audience, o);

  const list = await ask({});
  if (list.status !== 200 || !Array.isArray(list.out.expected)) throw new Error(`The service answered ${list.status} to the list.`);
  const version = String(list.out.versionId ?? '');
  const ids = list.out.expected.filter((x) => typeof x === 'string' && SAFE.test(x));
  log(`Version ${SAFE.test(version) ? version : '(unknown)'}: ${ids.length} to test.`);
  let bad = 0;
  for (const businessId of ids) {
    const r = await ask({ businessId });
    const g = r.out;
    if (r.status !== 200) {
      bad++;
      log(`::error title=Answer exam::${businessId}: the service answered ${r.status}${g.error && SAFE.test(g.error) ? ` (${g.error})` : ''}.`);
      continue;
    }
    const fails = (g.newFailures ?? []).filter((x) => typeof x === 'string' && QUESTION.test(x));
    const counts = `${Number(g.passed) || 0} of ${Number(g.total) || 0} right`;
    if (g.ok === true) log(`${businessId}: passed (${counts}).`);
    else if (g.ok === false) {
      bad++;
      log(`::error title=Answer exam::${businessId}: new wrong answers (${counts}). Questions: ${fails.join(', ') || '(see Admin)'}.`);
    } else {
      bad++;
      log(`::error title=Answer exam::${businessId}: not tested${g.skipped && SAFE.test(g.skipped) ? ` (${g.skipped})` : ''}.`);
    }
  }
  return { version, tested: ids.length, bad };
}

async function main() {
  try {
    const r = await runGate(process.env.EXAM_ENGINE || process.env.EXAM_AUDIENCE || '', process.env.EXAM_AUDIENCE || '');
    if (r.bad) {
      console.log(`${r.bad} of ${r.tested} didn’t pass: the new version must not go live (or the team overrides once in Admin).`);
      process.exit(1);
    }
    console.log(`All ${r.tested} passed: the new version may go live.`);
  } catch (e) {
    console.log(`::error title=Answer exam::${String((e as Error).message ?? e).replace(/[\r\n]+/g, ' ')}`);
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) void main();
