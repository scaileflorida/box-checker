// The files in this folder are copies: their home is the private engine repository, which publishes them here with
// a list of fingerprints (published.json). A fix made straight here would be undone by the next publish, so this
// fails until the fix is made at home and published again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const LIST = new URL('./published.json', import.meta.url);
// At home there is no list (it is written when publishing), so there is nothing to compare.
test('every robot file is exactly as it was published', { skip: !existsSync(LIST) }, () => {
  const published = JSON.parse(readFileSync(LIST, 'utf8'));
  const here = Object.fromEntries(readdirSync(new URL('./', import.meta.url)).filter((n) => n !== 'published.json')
    .map((n) => [n, createHash('sha256').update(readFileSync(new URL(n, import.meta.url), 'utf8')).digest('hex')]));
  assert.deepEqual(here, published, 'Changed straight in this repository. Make the change in the engine repository and publish it.');
});
