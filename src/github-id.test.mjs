import assert from 'node:assert/strict';
import test from 'node:test';
import { githubId } from './github-id.ts';

const run = async (answers) => {
  const waits = [];
  let calls = 0;
  const fetch = async () => { const a = answers[Math.min(calls++, answers.length - 1)]; if (a === 'down') throw new TypeError('fetch failed'); return new Response(JSON.stringify(a === 200 ? { value: 'id-1' } : {}), { status: a }); };
  const out = await githubId('https://id.example/x?a=1', 't', 'https://e.example', { fetch, wait: async (ms) => waits.push(ms) }).catch((e) => e.message);
  return { out, calls, waits };
};

test('a short GitHub outage does not stop a run', async () => {
  assert.deepEqual(await run([503, 'down', 200]), { out: 'id-1', calls: 3, waits: [2000, 5000] });
});
test('gives up after four tries', async () => {
  const r = await run([503]);
  assert.equal(r.calls, 4);
  assert.match(r.out, /503/);
});
test('a refusal is not asked again', async () => {
  const r = await run([403]);
  assert.equal(r.calls, 1);
  assert.match(r.out, /403/);
});
