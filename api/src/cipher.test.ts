import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { encrypt, decrypt } from './cipher';

test('cifrado de mensajes', () => {
  process.env.MESSAGE_KEY = randomBytes(32).toString('base64');
  const stored = encrypt('hola', 'a:b');
  assert.equal(decrypt(stored, 'a:b'), 'hola');
  assert.throws(() => decrypt(stored, 'b:a'));
});
