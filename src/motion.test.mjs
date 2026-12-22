// The robot must notice a chat box whose animations were taken out (Dec 22: it didn't, because it asks for reduced motion).
import test from 'node:test';
import assert from 'node:assert/strict';
import { motionChecks } from './motion.ts';

const failed = (m) => motionChecks(m).filter((c) => !c.pass).length;
test('a lively box passes', () => assert.equal(failed({ opened: true, opening: 'fdcirc', banner: 'moving' }), 0));
test('no opening animation or a still banner fails', () => {
  assert.equal(failed({ opened: true, opening: null, banner: 'moving' }), 1);
  assert.equal(failed({ opened: true, opening: 'fdcirc', banner: 'still' }), 1);
});
test("couldn't be measured is not a fail", () => {
  assert.deepEqual(motionChecks(null), []);
  assert.deepEqual(motionChecks({ opened: false, opening: null, banner: 'none' }), []);
});
