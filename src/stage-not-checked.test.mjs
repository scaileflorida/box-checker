// Guard (Dec 21): when GitHub has no Mac free, "Real iPhones" is "couldn't check", never a fail. Four runs of
// Scaile's own design were blocked from Approve by a failed "Real iPhones" row that only meant "no Mac free".
// A real iPhone failure (iphone.ts runSafariStage results) stays a fail; only "the stage didn't run" changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

test('the Mac stage not running sends "couldn\'t check", not a fail', () => {
  const yml = read('../.github/workflows/check-box.yml');
  const finish = yml.slice(yml.indexOf('\n  finish:'));
  assert.match(finish, /device:"Real iPhones"[^}]*pass:true,checks:0,failed:\[\],unchecked:\[/, 'finish job must send an unchecked row');
  assert.doesNotMatch(finish, /pass:false/, 'finish job must not send a failed row');

  const stage = read('safari-stage.ts');
  const fn = stage.slice(stage.indexOf('export async function reportStageProblem'));
  assert.match(fn, /realIphonesNotChecked\(/, 'reportStageProblem must use realIphonesNotChecked');
  assert.doesNotMatch(fn, /pass: false/);

  const contract = read('contract.ts');
  const row = contract.slice(contract.indexOf('export function realIphonesNotChecked'));
  assert.match(row, /pass: true, checks: 0, failed: \[\], unchecked: \[/);
});
