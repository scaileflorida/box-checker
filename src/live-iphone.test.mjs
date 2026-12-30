// Guard (Dec 21): nine live checks in a row never started, because GitHub had no newer Mac free, and every update
// waited. The check on every phone size (Linux) decides; a missing Mac is a note; a real iPhone failure still stops.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const live = read('../.github/workflows/live-iphone.yml');
const code = (yml) => yml.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');

test('no workflow asks for the Macs GitHub runs short of', () => {
  for (const f of ['live-iphone.yml', 'check-box.yml']) {
    const macs = [...code(read(`../.github/workflows/${f}`)).matchAll(/runs-on: *(macos\S*)/g)].map((m) => m[1]);
    assert.ok(macs.length, `${f} has a Mac job`);
    for (const m of macs) assert.match(m, /-intel$/, `${f} uses ${m}`);
  }
});

test('a check never waits behind another one', () => {
  assert.doesNotMatch(code(live), /^\s*concurrency:/m);
});

test('every phone size we support is on the list', () => {
  const list = read('phone-sizes.ts');
  const has = (w, h) => assert.match(list, new RegExp(`\\(.*, ${w}, ${h},`), `${w}x${h}`);
  for (const [w, h] of [[375, 667], [375, 812], [390, 844], [430, 932], [440, 956], [360, 740], [412, 915], [673, 841], [344, 882]]) has(w, h);
});

// Runs the verdict job's own script, so the rule itself is tested, not its wording. A stand-in "gh" answers with the
// Mac jobs as GitHub would, and "sleep" moves on to the next answer instead of waiting. "passed+failed" = two iPhones,
// "passed/broke" = one iPhone on two Macs.
const script = live.slice(live.lastIndexOf('run: |') + 6).split('\n').map((l) => l.replace(/^ {10}/, '')).join('\n');
const step = (name, conclusion) => ({ name, conclusion });
const MAC = {
  passed: { status: 'completed', steps: [step('The live chat box on iPhones', 'success'), step('A real iPhone failed a check', 'skipped')] },
  failed: { status: 'completed', steps: [step('The live chat box on iPhones', 'failure'), step('A real iPhone failed a check', 'failure')] },
  broke: { status: 'completed', steps: [step('The live chat box on iPhones', 'failure'), step('A real iPhone failed a check', 'skipped')] },
  unfinished: { status: 'completed', steps: [step('The live chat box on iPhones', 'failure'), step('A real iPhone failed a check', 'skipped'), step("A real iPhone didn't finish its check", 'failure')] },
  running: { status: 'in_progress', steps: [step('The live chat box on iPhones', null)] },
  waiting: { status: 'queued', steps: [] },
};
function verdict(sizes, macs, { speed = 'success', minutes = 1 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'verdict-'));
  try {
    [macs].flat().forEach((m, i) => writeFileSync(join(dir, `${i}.json`), JSON.stringify({ jobs: [{ name: 'Every phone size', ...MAC.passed }, ...m.split('+').filter(Boolean).flatMap((x, k) => x.split('/').map((y, spare) => ({ name: `Real iPhone Safari (${k}${spare ? '-spare' : ''})`, ...MAC[y] })))] })));
    writeFileSync(join(dir, 'run.json'), JSON.stringify({ run_started_at: new Date(Date.now() - minutes * 60_000).toISOString().replace(/\.\d+Z/, 'Z') }));
    writeFileSync(join(dir, 'turn'), '0');
    writeFileSync(join(dir, 'gh'), `#!/bin/bash\ncase "$2" in *jobs*) f=$(cat ${dir}/turn).json ;; *) f=run.json ;; esac\nexec jq -r "$4" "${dir}/$f"\n`, { mode: 0o755 });
    writeFileSync(join(dir, 'sleep'), `#!/bin/bash\necho $(( $(cat ${dir}/turn) + 1 )) > ${dir}/turn\n`, { mode: 0o755 });
    const env = { PATH: `${dir}:${process.env.PATH}`, GITHUB_STEP_SUMMARY: '/dev/null', GITHUB_REPOSITORY: 'x/y', GITHUB_RUN_ID: '1', JOBS: 'repos/x/y/actions/runs/1/attempts/1/jobs', SIZES: sizes, SPEED: speed };
    const r = spawnSync('bash', ['-e', '-c', script], { env, timeout: 10_000 });
    return { ok: r.status === 0, waited: Number(readFileSync(join(dir, 'turn'), 'utf8')) };
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test('the verdict', () => {
  assert.deepEqual(verdict('success', 'passed'), { ok: true, waited: 0 });
  assert.deepEqual(verdict('success', 'broke'), { ok: true, waited: 0 }, 'a Mac that broke says nothing about the chat box');
  assert.equal(verdict('success', 'failed').ok, false, 'a real iPhone failure stops it');
  for (const s of ['failure', 'cancelled', 'skipped']) assert.equal(verdict(s, 'passed').ok, false, `sizes ${s}`);
  for (const speed of ['failure', 'cancelled', 'skipped', '']) assert.equal(verdict('success', 'passed', { speed }).ok, false, `speed ${speed}`);
});

test('the answer waits for a Mac that started, not for one that never comes', () => {
  assert.deepEqual(verdict('success', 'waiting', { minutes: 6 }), { ok: true, waited: 0 }, 'no Mac after 5 minutes: go on');
  assert.deepEqual(verdict('success', ['waiting', 'running', 'failed']), { ok: false, waited: 2 });
  assert.deepEqual(verdict('success', ['running', 'running', 'failed'], { minutes: 20 }), { ok: false, waited: 2 }, 'started: always waited for');
});

// Since Dec 29 each iPhone has its own Mac.
test('two iPhones: a failed one stops it, and one that is done never answers for the other', () => {
  assert.deepEqual(verdict('success', 'passed+passed'), { ok: true, waited: 0 });
  assert.equal(verdict('success', 'passed+failed').ok, false);
  assert.equal(verdict('success', 'failed+broke').ok, false);
  assert.deepEqual(verdict('success', ['passed+running', 'passed+running', 'passed+failed'], { minutes: 20 }), { ok: false, waited: 2 });
  assert.deepEqual(verdict('success', ['passed+waiting', 'passed+running', 'passed+failed']), { ok: false, waited: 2 });
  assert.deepEqual(verdict('success', ['running+waiting', 'failed+waiting'], { minutes: 6 }), { ok: false, waited: 1 });
  assert.deepEqual(verdict('success', 'passed+waiting', { minutes: 6 }), { ok: true, waited: 0 }, 'its Mac never came');
  assert.deepEqual(verdict('success', ['', 'passed+failed']), { ok: false, waited: 1 }, 'GitHub has not listed them yet');
  assert.match(code(live), /fail-fast: false/);
});

// Guard (Dec 30): one Mac lost touch, the next one hung for 39 minutes, and a good version waited 50 minutes.
test('each iPhone has a spare Mac: the first to finish answers, and a failed check on either stops it', () => {
  assert.match(code(live), /\["smallest","largest","smallest-spare","largest-spare"\]/, 'both iPhones get a Mac before a spare does');
  assert.match(code(live), /IPHONES: \$\{\{ inputs\.iphones \|\| \(startsWith\(matrix\.iphone, 'smallest'\) && 'smallest' \|\| 'largest'\) \}\}/);
  assert.deepEqual(verdict('success', 'passed/running+running/passed', { minutes: 20 }), { ok: true, waited: 0 }, 'nobody waits for the slower Mac');
  assert.deepEqual(verdict('success', 'passed/broke+broke/passed'), { ok: true, waited: 0 });
  assert.deepEqual(verdict('success', 'passed/unfinished+passed/waiting'), { ok: true, waited: 0 });
  assert.equal(verdict('success', 'passed/failed+passed/passed').ok, false, 'a failed check is never outvoted');
  assert.equal(verdict('success', 'failed/passed+passed/running').ok, false);
  assert.deepEqual(verdict('success', ['passed/passed+broke/running', 'passed/passed+broke/failed'], { minutes: 20 }), { ok: false, waited: 1 }, 'the spare is waited for');
  assert.deepEqual(verdict('success', ['passed/passed+unfinished/running', 'passed/passed+unfinished/passed'], { minutes: 20 }), { ok: true, waited: 1 });
});

test('a check that stopped halfway is a no when nobody else finished it', () => {
  for (const macs of ['unfinished', 'unfinished/broke+passed', 'passed+unfinished/unfinished', 'unfinished/waiting+passed/passed']) assert.deepEqual(verdict('success', macs, { minutes: 20 }), { ok: false, waited: 0 }, macs);
});

// Runs the page's own way of talking to this machine, with a stand-in for its little website.
test('the page asks again when the machine is slow or misses a question, and says so when it stays silent', async () => {
  const page = read('live-check.js');
  const part = (from, to) => page.slice(page.indexOf(from), page.indexOf(to));
  const src = part('  async function post(', '  function wait(') + part('  async function shot(', '  function px(');
  const talk = (fetch, R) => new Function('fetch', 'R', 'wait', `${src}; return { post, shot };`)(fetch, R, async () => {});
  const site = (answers, asked) => async (path) => {
    asked.push(path);
    const a = answers.shift() ?? 'ok';
    if (a === 'lost') throw new TypeError('Load failed');
    return { text: async () => a };
  };
  let R = {}, asked = [];
  await talk(site(['lost', 'wait', 'wait', 'ok'], asked), R).shot('closed');
  assert.deepEqual([asked.length, R.lost], [4, undefined]);
  R = {}; asked = [];
  await assert.rejects(talk(site(Array(20).fill('lost'), asked), R).shot('closed'), /Load failed/);
  assert.deepEqual([asked.length, R.lost], [3, true]);
  const ts = read('live-iphone.ts');
  assert.match(ts, /if \(report\.lost && c\.name === 'the check finished'\) lost = true; else broken = true;/, 'every other failed check stays a failure');
  assert.match(ts, /broken \? 'failed' : lost \? 'unfinished' :/);
});

test('a phone command that hangs, even one that ignores "stop", still ends in time', async () => {
  const { runLater } = await import('./simulator.ts');
  const t0 = Date.now();
  await assert.rejects(runLater('sleep', ['20'], 300, 300), /sleep: /);
  await assert.rejects(runLater('sh', ['-c', 'trap "" TERM; sleep 6; sleep 6'], 300, 300), /sh: /);
  await assert.rejects(runLater('sleep', ['3'], 1000, -700), /sleep: no answer after 1 seconds/, 'and when nothing stops it');
  assert.ok(Date.now() - t0 < 4000);
  assert.equal((await runLater('echo', ['hi'])).trim(), 'hi');
});

// Guard (Dec 22): runs of the same code disagreed, because the check read the page before the phone was ready.
test('the check waits for the phone before it judges the chat box', () => {
  const page = read('live-check.js');
  assert.doesNotMatch(page, /scrollTo\(0, 600\);\s*await wait\(\d+\);\s*var y0/, 'no fixed wait before reading the scroll position');
  assert.match(page, /if \(still < 3\) throw/);
  const sizes = read('phone-sizes.ts');
  assert.match(sizes, /waitForFunction\(told,/, 'waits until the browser told the page about its new size');
});

// Guard (Dec 22): a run started without a key failed at once, with nothing checked.
test('a run started without a chat key still has one', () => {
  assert.match(readFileSync(new URL('../.github/workflows/live-iphone.yml', import.meta.url), 'utf8'), /LIVE_CHAT_KEY: .*\|\| 'pk_[A-Za-z0-9_]{8,80}' \}\}/);
});

// Since Dec 29 the Macs can start before the version is up. An answer must be about that version and no other.
test('started early: nothing is checked before the version is up, and no answer when its build stopped', () => {
  const yml = code(live);
  const job = (name) => yml.slice(yml.indexOf(`\n  ${name}:\n`)).split(/\n(?= {2}\w+:\n)/)[1] ?? '';
  for (const name of ['sizes', 'speed']) assert.match(job(name), /needs: ready\n\s+if: needs\.ready\.outputs\.go == 'yes'/, name);
  assert.match(job('verdict'), /needs: \[ready, sizes, speed\]\n\s+if: \$\{\{ always\(\) && needs\.ready\.outputs\.go != 'no' \}\}/);
  assert.doesNotMatch(job('iphone'), /needs:/, 'the Macs start at once');
  assert.match(job('speed'), /node \.\.\/src\/early\.mjs same/);
  assert.match(yml, /EARLY_WAIT: \$\{\{ inputs\.wait \}\}/);
  // The go-live step (private repository) finds the run by this name.
  assert.match(yml, /run-name: Live iPhone check \$\{\{ inputs\.engine \|\| 'live' \}\}\$\{\{ inputs\.wait && format\(' \(\{0\}\)', inputs\.wait\) \|\| '' \}\}/);
  const ts = read('live-iphone.ts');
  assert.ok(ts.indexOf('versionIsUp({') < ts.indexOf('await check(phone)') && ts.lastIndexOf('await sameVersion(') > ts.indexOf('await check(phone)'));
});

test('a dropped connection to the Mac itself is tried again, and three in a row still fail', async () => {
  const code = readFileSync(new URL('./live-check.js', import.meta.url), 'utf8');
  const source = code.slice(code.indexOf('async function post('), code.indexOf('  function wait('));
  const make = (drops) => {
    let asked = 0;
    const fetch = async () => { asked++; if (asked <= drops) throw new TypeError('Load failed'); return { text: async () => 'ok' }; };
    return { post: new Function('fetch', 'wait', `${source}; return post;`)(fetch, async () => {}), asked: () => asked };
  };
  const twice = make(2);
  assert.equal(await twice.post('/shot?name=closed'), 'ok');
  assert.equal(twice.asked(), 3);
  await assert.rejects(make(3).post('/shot?name=closed'), /Load failed/);
});

// The step's own script again, with a stand-in download: 'hangs', 'fails' or 'works', one word for each try.
test('a browser download that hangs is stopped and tried again, and three times is enough', () => {
  const at = live.indexOf("name: Browsers (Safari's and Chrome's engines)");
  const lines = live.slice(live.indexOf('run: |', at) + 6).split('\n').slice(1);
  const own = lines.slice(0, lines.findIndex((l) => l && !l.startsWith('          '))).map((l) => l.slice(10)).join('\n');
  assert.match(own, /timeout -k 5 180 npx playwright install --with-deps chromium webkit;/);
  const run = (...tries) => {
    const dir = mkdtempSync(join(tmpdir(), 'browsers-'));
    try {
      tries.forEach((t, i) => writeFileSync(join(dir, `try${i + 1}`), t));
      writeFileSync(join(dir, 'n'), '0');
      writeFileSync(join(dir, 'npx'), `#!/bin/bash\nn=$(( $(cat ${dir}/n) + 1 )); echo $n > ${dir}/n\ncase $(cat ${dir}/try$n) in works) exit 0 ;; fails) exit 1 ;; *) exec sleep 30 ;; esac\n`, { mode: 0o755 });
      writeFileSync(join(dir, 'sudo'), `#!/bin/bash\necho "$@" >> ${dir}/sudo.txt\nexit 1\n`, { mode: 0o755 });
      const r = spawnSync('bash', ['-e', '-c', own.replace('-k 5 180', '-k 1 0.5')], { env: { PATH: `${dir}:${process.env.PATH}` }, timeout: 10_000 });
      return { ok: r.status === 0, tries: Number(readFileSync(join(dir, 'n'), 'utf8')) };
    } finally {
      rmSync(dir, { recursive: true });
    }
  };
  assert.deepEqual(run('works'), { ok: true, tries: 1 });
  assert.deepEqual(run('hangs', 'works'), { ok: true, tries: 2 });
  assert.deepEqual(run('fails', 'hangs', 'works'), { ok: true, tries: 3 });
  assert.deepEqual(run('fails', 'fails', 'fails'), { ok: false, tries: 3 });
});
