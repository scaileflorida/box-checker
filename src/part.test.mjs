// The rule of src/part.mjs: nothing that comes from the work is ever printed here, whatever the work does.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { asOther, quietly, SAY, settings } from './part.mjs';

const PART = fileURLToPath(new URL('./part.mjs', import.meta.url));

test('without a round it does nothing, and says only that', () => {
  for (const ROUND of ['', 'secret-words', '../x']) {
    const r = spawnSync('node', [PART], { env: { PATH: process.env.PATH, PART: '3', ROUND, DOOR: 'https://example.com' }, encoding: 'utf8' });
    assert.deepEqual([r.status, r.stdout, r.stderr], [1, `Part 3 ${SAY.closed}\n`, '']);
  }
});

test('an unexpected problem is never described', () => {
  // No GitHub here, so asking for the ID breaks. The words of that error stay out.
  const r = spawnSync('node', ['--input-type=module', '-e', `globalThis.setTimeout = (f) => { setImmediate(f); return 0; }; process.argv[1] = ${JSON.stringify(PART)}; await import(${JSON.stringify(PART)})`], {
    env: { PATH: process.env.PATH, PART: '1', ROUND: 'a'.repeat(32), DOOR: 'https://nobody.scaileflorida.workers.dev' }, encoding: 'utf8',
  });
  assert.equal(r.stderr, '');
  assert.ok(['', ...Object.values(SAY).map((s) => `Part 1 ${s}\n`)].includes(r.stdout), r.stdout);
});

test('the work gets none of GitHub’s settings', () => {
  const env = settings({ PATH: '/bin', GITHUB_OUTPUT: 'x', GITHUB_STEP_SUMMARY: 'x', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'x', RUNNER_TEMP: 'x', DOOR: 'x' }, { HOME: '/h' });
  assert.deepEqual(env, { PATH: '/bin', CI: '1', HOME: '/h' });
  assert.deepEqual(asOther(env, 'node', ['a']), ['sudo', ['-n', '-u', 'work', '--', 'env', '-i', 'PATH=/bin', 'CI=1', 'HOME=/h', 'node', 'a']]);
});

test('everything it says goes to the file, and it is stopped when it takes too long', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'part-test-'));
  const log = join(dir, 'log');
  const run = (code, ms) => quietly('node', ['-e', code], { cwd: dir, env: settings(process.env), log, ms });
  assert.deepEqual(await run('console.log("one"); console.error("::error::two"); process.exit(1)'), { ok: false, late: false });
  assert.deepEqual(await run('console.log("three")'), { ok: true, late: false });
  assert.deepEqual(await run('setInterval(() => {}, 1000)', 300), { ok: false, late: true });
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n').sort(), ['::error::two', 'one', 'three']);
  rmSync(dir, { recursive: true, force: true });
});
