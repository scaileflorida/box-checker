// Guard (Dec 21): nine live checks in a row never started, because GitHub had no newer Mac free, and every update
// waited. The check on every phone size (Linux) decides; a missing Mac is a note; a real iPhone failure still stops.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

// Runs the verdict job's own script, so the rule itself is tested, not its wording.
const script = live.slice(live.lastIndexOf('run: |') + 6).split('\n').map((l) => l.replace(/^ {10}/, '')).join('\n');
const verdict = (SIZES, IPHONE, SPEED = 'success') =>
  spawnSync('bash', ['-e', '-c', script], { env: { PATH: process.env.PATH, GITHUB_STEP_SUMMARY: '/dev/null', SIZES, IPHONE, SPEED } }).status;

test('the verdict', () => {
  assert.equal(verdict('success', 'passed'), 0);
  assert.equal(verdict('success', ''), 0, 'no Mac free never holds up a version');
  assert.equal(verdict('success', 'not-checked'), 0);
  assert.notEqual(verdict('success', 'failed'), 0, 'a real iPhone failure stops it');
  for (const s of ['failure', 'cancelled', 'skipped']) assert.notEqual(verdict(s, 'passed'), 0, `sizes ${s}`);
  for (const s of ['failure', 'cancelled', 'skipped', '']) assert.notEqual(verdict('success', 'passed', s), 0, `speed ${s}`);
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
