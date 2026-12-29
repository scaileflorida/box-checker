// One computer of a check that is split over several (.github/workflows/parts.yml).
// This repository and its logs are public, and what is checked here is not. So this file:
//   - fetches the work with GitHub's signed ID, only while the run is going (no password is stored here);
//   - runs it with everything it says caught in a file, never on this page, and without GitHub's own settings, so it
//     can't write a summary, a note, an output or a saved file here either;
//   - runs it as another user of this computer, who can't read or change anything of GitHub's here either;
//   - sends that file to the private service and deletes everything;
//   - prints only the lines in SAY. Nothing that came from the work is ever put in a line, not even an error's text.
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, createWriteStream, mkdirSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

export const SAY = {
  passed: 'passed',
  failed: 'failed. Why is in the private log.',
  late: 'stopped: it took too long.',
  closed: 'did nothing: there is no work for this run.',
  lost: 'finished, but its result could not be handed in.',
  broke: 'stopped: the robot itself had a problem.',
};
/** The only settings the work gets. Everything of GitHub's stays out. */
const KEEP = ['PATH', 'LANG', 'TZ'];
export const settings = (env, more = {}) => ({ ...Object.fromEntries(KEEP.filter((k) => env[k]).map((k) => [k, env[k]])), CI: '1', ...more });

/** The user the work runs as: no rights, and nothing of ours is open to it. */
const OTHER = 'work';
const root = (...args) => execFileSync('sudo', ['-n', ...args], { stdio: 'ignore' });
export const asOther = (env, cmd, args) => ['sudo', ['-n', '-u', OTHER, '--', 'env', '-i', ...Object.entries(env).map(([k, v]) => `${k}=${v}`), cmd, ...args]];

const LONGEST_MS = 15 * 60_000;
const MOST_LOG = 20_000_000;

/** Runs a command with all its words going to `log`, and stops it and everything it started at the end. */
export function quietly(cmd, args, { cwd, env, log, ms = LONGEST_MS, sweep = () => {} }) {
  return new Promise((done) => {
    const file = createWriteStream(log, { flags: 'a' });
    const child = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let late = false;
    let size = 0;
    const keep = (part) => {
      size += part.length;
      if (size < MOST_LOG) file.write(part);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const stop = () => {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // Already gone.
      }
      sweep();
    };
    const clock = setTimeout(() => { late = true; stop(); }, ms);
    const end = (ok) => {
      clearTimeout(clock);
      stop();
      file.end(() => done({ ok: ok && !late, late }));
    };
    child.on('error', () => end(false));
    child.on('exit', (code) => setTimeout(() => end(code === 0), 200));
  });
}

async function id(env) {
  const r = await fetch(`${env.ACTIONS_ID_TOKEN_REQUEST_URL}&audience=${encodeURIComponent(env.DOOR)}`, { headers: { Authorization: `Bearer ${env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` } });
  if (!r.ok) throw new Error();
  return (await r.json()).value;
}

/** Tries again when the line is down. A "no" from the door stays a no. */
async function ask(env, path, body) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`${env.DOOR}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${await id(env)}`, 'x-round': env.ROUND, 'x-part': env.PART }, body, signal: AbortSignal.timeout(90_000) });
      if (r.status < 500) return r;
    } catch {
      // Tried again below.
    }
    if (i === 3) return null;
    await new Promise((r) => setTimeout(r, 2000 * 3 ** i));
  }
}

/** What to say, as a key of SAY. */
export async function work(env) {
  const got = await ask(env, '/code');
  if (!got?.ok) return got ? 'closed' : 'broke';
  const dir = mkdtempSync(join(tmpdir(), 'work-'));
  try {
    const code = join(dir, 'code');
    const log = join(dir, 'log');
    const result = join(code, 'part-result.json');
    mkdirSync(code);
    const pack = Buffer.from(await got.arrayBuffer());
    const unpack = spawn('tar', ['-xz', '-C', code], { stdio: ['pipe', 'ignore', 'ignore'] });
    unpack.stdin.on('error', () => {});
    unpack.stdin.end(pack);
    if (await new Promise((r) => { unpack.on('error', () => r(1)); unpack.on('exit', r); })) return 'broke';
    // The other user may walk through to its own folder and see nothing else; the log stays ours.
    chmodSync(dir, 0o711);
    root('useradd', '--create-home', OTHER);
    root('chown', '-R', OTHER, code);
    const [cmd, args] = asOther(settings(env, { HOME: `/home/${OTHER}` }), 'node', ['scripts/part.mjs', env.PART, result]);
    // pkill says 1 when nothing of it is left: that is fine.
    const sweep = () => { try { root('pkill', '-KILL', '-u', OTHER); } catch { /* nothing left */ } };
    const ran = await quietly(cmd, args, { cwd: code, env: settings(env), log, sweep });
    const read = (f) => { try { return statSync(f).size < 50_000_000 ? readFileSync(f, 'utf8') : ''; } catch { return ''; } };
    const sent = await ask(env, '/result', gzipSync(JSON.stringify({ ok: ran.ok, late: ran.late, result: read(result), log: read(log) })));
    if (!sent?.ok) return 'lost';
    return ran.ok ? 'passed' : ran.late ? 'late' : 'failed';
  } finally {
    root('rm', '-rf', dir, `/home/${OTHER}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { env } = process;
  const part = /^\d{1,2}$/.test(env.PART ?? '') ? env.PART : '?';
  const say = (what) => {
    console.log(`Part ${part} ${SAY[what]}`);
    process.exit(what === 'passed' ? 0 : 1);
  };
  // Never an error's own words.
  process.on('uncaughtException', () => say('broke'));
  process.on('unhandledRejection', () => say('broke'));
  if (part === '?' || !/^[0-9a-f]{32}$/.test(env.ROUND ?? '') || !/^https:\/\/[a-z0-9-]+\.scaileflorida\.workers\.dev$/.test(env.DOOR ?? '')) say('closed');
  else work(env).then(say, () => say('broke'));
}
