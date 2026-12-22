// The speed check must stop a chat box that slows a website, and must run before every version (owner, Dec 22).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIMITS, decide, judge, middle } from '../speed/rules.mjs';

const plain = { score: 100, shown: 600, blocked: 0, jump: 0, kilobytes: 0, holdsPage: 0, loaded: 0 };
const good = { ...plain, shown: 630, kilobytes: 38, loaded: 1 };
const failed = (box) => judge(plain, { ...good, ...box }).filter((c) => !c.pass).length;

test("today's chat box passes, and a faster page is never a fail", () => {
  assert.equal(failed({}), 0);
  assert.equal(failed({ shown: 500 }), 0);
});
test('each way of slowing the page fails', () => {
  assert.equal(failed({ score: 90 }), 1);
  assert.equal(failed({ shown: 1000 }), 1);
  assert.equal(failed({ blocked: 400 }), 1);
  assert.equal(failed({ jump: 0.1 }), 1);
  assert.equal(failed({ kilobytes: LIMITS.kilobytes + 1 }), 1);
  assert.equal(failed({ holdsPage: 1 }), 1);
});
test('a chat box that never loaded is not "fast"', () => assert.equal(failed({ loaded: 0 }), 1));
test("one slow run doesn't decide", () => assert.equal(middle([10, 900, 12]), 12));
const pages = (waits) => { let i = 0; return async (p) => (p === 'box' ? { ...good, blocked: waits[i++] } : plain); };
test('over a limit is measured again, and every run counts', async () => {
  const noise = await decide(pages([110, 130, 0, 0, 20, 0, 0, 60, 0]));
  assert.equal(noise.runs, 9);
  assert.ok(noise.checks.every((c) => c.pass));
  const slow = await decide(pages([110, 130, 120, 150, 90, 140, 160, 0, 130]));
  assert.equal(slow.checks.filter((c) => !c.pass).length, 1);
  assert.equal((await decide(pages([0, 20, 0]))).runs, 3);
});
test('the live check runs it, and the answer waits for it', () => {
  const yml = readFileSync(new URL('../.github/workflows/live-iphone.yml', import.meta.url), 'utf8');
  assert.match(yml, /run: node speed\.mjs/);
  assert.match(yml, /needs: \[sizes, speed, iphone\]/);
});
