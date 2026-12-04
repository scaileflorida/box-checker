// The robot's first step on GitHub: get this job's one-time key from the engine, with no password of ours.
// GitHub gives each run a short-lived signed ID ("this is run N of check-box.yml on main of box-checker, started
// by Run workflow"); the engine checks GitHub's signature and those facts, then answers with the job's key. The
// key is hidden in the log and handed to the next steps (DESIGN_JOB_KEY). The ID itself is never printed.
//   DESIGN_ENGINE=https://ENGINE DESIGN_JOB=<job id> npx tsx claim.ts [--optional]
// --optional: a job that's no longer waiting (it already finished) is fine: no key, nothing to do.
// Needs the workflow's "permissions: id-token: write".
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export class ClaimRefused extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function claimKey(engine: string, job: string, o: { env?: NodeJS.ProcessEnv; fetch?: typeof fetch } = {}): Promise<string> {
  const env = o.env ?? process.env;
  const f = o.fetch ?? fetch;
  const idUrl = env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const idToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!idUrl || !idToken) throw new Error('No GitHub ID here: this runs on GitHub, in a workflow with "id-token: write".');
  if (!/^[0-9a-f-]{36}$/i.test(job)) throw new Error('The job number looks wrong.');
  const audience = engine.replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(audience)) throw new Error('The engine’s address must be https://host.');
  const got = await f(`${idUrl}${idUrl.includes('?') ? '&' : '?'}audience=${encodeURIComponent(audience)}`, { headers: { Authorization: `Bearer ${idToken}`, Accept: 'application/json' } });
  if (!got.ok) throw new Error(`GitHub didn’t give an ID (${got.status}).`);
  const id = ((await got.json().catch(() => ({}))) as { value?: string }).value;
  if (!id) throw new Error('GitHub’s answer had no ID in it.');
  if (env.GITHUB_ACTIONS === 'true') console.log(`::add-mask::${id}`);
  const res = await f(`${audience}/v1/design-jobs/${encodeURIComponent(job)}/claim`, { method: 'POST', headers: { Authorization: `Bearer ${id}`, Accept: 'application/json' } });
  const body = (await res.json().catch(() => ({}))) as { key?: string; errors?: string[] };
  if (!res.ok || !body.key) throw new ClaimRefused(`The engine answered ${res.status} to the claim${body.errors?.length ? `: ${body.errors.join(' ').replace(/\.+$/, '')}` : ''}.`, res.status);
  return body.key;
}

async function main() {
  const optional = process.argv.includes('--optional');
  try {
    const key = await claimKey(process.env.DESIGN_ENGINE ?? '', process.env.DESIGN_JOB ?? '');
    console.log(`::add-mask::${key}`);
    if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `DESIGN_JOB_KEY=${key}\n`);
    console.log('Got this job’s key from the engine (hidden).');
  } catch (e) {
    if (optional && e instanceof ClaimRefused && e.status === 409) {
      console.log(`Nothing to do: ${e.message}`);
      return;
    }
    console.log(`::error title=Claim::${String((e as Error).message ?? e).replace(/[\r\n]+/g, ' ')}`);
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) void main();
