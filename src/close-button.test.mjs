// Guard (Dec 21): every checker must press the chat's close X (button.cx), never "the first header button",
// which is the back arrow when Home is on. check.js missed the Dec 19 live-check.js fix and failed a real design.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('.', import.meta.url);
const files = readdirSync(dir).filter((f) => /\.(js|ts)$/.test(f) && !f.endsWith('.test.mjs'));

test('checkers close the chat with the close X', () => {
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    assert.ok(!/header button\.ib:not\(\[aria-controls\]\)/.test(src), f + ' uses the old close selector (hits the back arrow)');
  }
  for (const f of ['check.js', 'live-check.js']) {
    assert.match(readFileSync(new URL(f, dir), 'utf8'), /header button\.cx/, f + ' must press button.cx');
  }
});
