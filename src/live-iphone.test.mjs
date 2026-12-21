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
const verdict = (SIZES, IPHONE) =>
  spawnSync('bash', ['-e', '-c', script], { env: { PATH: process.env.PATH, GITHUB_STEP_SUMMARY: '/dev/null', SIZES, IPHONE } }).status;

test('the verdict', () => {
  assert.equal(verdict('success', 'passed'), 0);
  assert.equal(verdict('success', ''), 0, 'no Mac free never holds up a version');
  assert.equal(verdict('success', 'not-checked'), 0);
  assert.notEqual(verdict('success', 'failed'), 0, 'a real iPhone failure stops it');
  for (const s of ['failure', 'cancelled', 'skipped']) assert.notEqual(verdict(s, 'passed'), 0, `sizes ${s}`);
});
