// The phone comparison: every call runs once on every setup, only numbers and ids are printed, and a spent budget stops it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'tsx/esm/api';
register();
const { runCompare } = await import('./phone-compare.ts');
const { runGate } = await import('./exam-gate.ts');

const env = { ACTIONS_ID_TOKEN_REQUEST_URL: 'https://id.example/x?y=1', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 't' };
function fake(answer) {
  const asked = [];
  const fetch = async (url, init) => {
    if (String(url).startsWith('https://id.example')) return Response.json({ value: 'signed-id' });
    assert.equal(init.headers.Authorization, 'Bearer signed-id');
    const body = JSON.parse(init.body);
    asked.push(body);
    const [out, status] = answer(body);
    return Response.json(out, { status: status ?? 200 });
  };
  return { asked, fetch };
}
const lists = { setups: ['today-low', 'bigger-low'], scenarios: ['voice:a:en', 'voice:b:es'] };

test('runs each call on each setup and prints only numbers and ids', async () => {
  const f = fake((b) => (b.compare.setup ? [{ ok: b.compare.setup === 'today-low', problems: 1, cents: 0.5, transcript: 'SECRET WORDS', turns: [{ firstSentenceMs: b.compare.setup === 'today-low' ? 900 : 1500, doneMs: 2000 }] }] : [lists]));
  const lines = [];
  const r = await runCompare('https://check.example', 'https://live.example', { env, fetch: f.fetch, log: (s) => lines.push(s) });
  assert.equal(f.asked.length, 5);
  assert.equal(new Set(f.asked.map((x) => JSON.stringify(x))).size, 5);
  assert.equal(r.stop, '');
  const text = lines.join('\n');
  assert.match(text, /today-low: 2 of 2 right; first sentence 900 ms/);
  assert.match(text, /bigger-low: 0 of 2 right; first sentence 1500 ms/);
  assert.match(text, /0\.500 cents a call/);
  assert.doesNotMatch(text, /SECRET|signed-id/);
});

test('one broken call is counted apart; a spent budget stops the run', async () => {
  let n = 0;
  const f = fake((b) => (!b.compare.setup ? [lists] : ++n === 1 ? [{ error: 'model_failed' }, 409] : [{ error: 'budget_spent' }, 409]));
  const r = await runCompare('https://check.example', 'https://live.example', { env, fetch: f.fetch, log: () => {} });
  assert.equal(r.stop, 'budget_spent');
  assert.equal(n, 2);
});

test('the answer exam still works through the shared helper', async () => {
  const f = fake((b) => (b.businessId ? [{ ok: b.businessId === 'biz-1', passed: 3, total: 4, newFailures: ['price:x:quote:en (chat)'] }] : [{ versionId: 'v1', expected: ['biz-1', 'biz-2'] }]));
  assert.deepEqual(await runGate('https://check.example', 'https://live.example', { env, fetch: f.fetch, log: () => {} }), { version: 'v1', tested: 2, bad: 1 });
});

test('another list of calls is asked for by name, every time', async () => {
  for (const [set, scenario] of [['danger', 'danger:gas-line:en'], ['reasons', 'reason:leak:en']]) {
    const f = fake((b) => (b.compare.setup ? [{ ok: true, problems: 0, cents: 0.5, turns: [] }] : [{ setups: ['live'], scenarios: [scenario] }]));
    await runCompare('https://check.example', 'https://live.example', { env, fetch: f.fetch, log: () => {} }, set);
    assert.deepEqual(f.asked, [{ compare: { set } }, { compare: { set, setup: 'live', scenario } }]);
  }
});
