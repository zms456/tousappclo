import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { AddressInfo } from 'node:net';
import { io as client } from 'socket.io-client';
import { startRealtime, notify } from './realtime';

test('el aviso llega solo con sesión válida', async () => {
  const server = createServer();
  const io = startRealtime(server, async (t) => (t === 'ok' ? { userId: 'b', sessionId: 's' } : null));
  await new Promise<void>((r) => server.listen(0, r));
  const url = `http://localhost:${(server.address() as AddressInfo).port}`;
  const connect = (token: string) => client(url, { path: '/api/socket.io', auth: { token }, reconnection: false });
  const bad = connect('no');
  await new Promise((r) => bad.on('connect_error', r));
  const good = connect('ok');
  await new Promise<void>((r) => good.on('connect', () => r()));
  const got = new Promise((r) => good.on('mensaje', r));
  notify('b', 'a');
  assert.deepEqual(await got, { from: 'a' });
  good.close();
  bad.close();
  await io.close();
});
