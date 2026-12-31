import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickRandom } from './limits';

test('elige la cantidad pedida sin repetir', () => {
  const all = Array.from({ length: 40 }, (_, i) => i);
  assert.equal(new Set(pickRandom(all, 30)).size, 30);
  assert.equal(pickRandom([1, 2], 30).length, 2);
});
