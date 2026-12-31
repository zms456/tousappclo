// Prueba de punta a punta contra la API levantada. Solo desarrollo.
import assert from 'node:assert/strict';
import { db } from './auth';
import { hashPassword, newToken, sha256 } from './security';
import { applyDowngrades } from './downgrade';

const stamp = String(Date.now()).slice(-8);
const slug = `prueba-${stamp}`;
const word = `zz${stamp}`;
const ids: string[] = [];
let failed = 0;

async function user(n: number, isAdmin = false) {
  const u = await db.user.create({ data: { phone: `+549${n}${stamp}`, email: `e2e${n}-${stamp}@example.com`, passwordHash: await hashPassword('clave-de-prueba'), phoneVerifiedAt: new Date(), emailVerifiedAt: new Date(), isAdmin } });
  const token = newToken();
  await db.session.create({ data: { tokenHash: sha256(token), userId: u.id } });
  ids.push(u.id);
  return { id: u.id, token };
}

async function call(token: string, method: string, path: string, body?: unknown, status = 200) {
  const res = await fetch('http://localhost:3000/api' + path, {
    method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data: any = await res.json().catch(() => ({}));
  assert.equal(res.status, status, `${method} ${path}: ${res.status} ${data.error ?? ''}`);
  return data;
}

async function step(name: string, fn: () => Promise<unknown>) {
  try { await fn(); console.log('OK   ', name); }
  catch (e) { failed++; console.log('FALLA', name, '-', (e as Error).message); }
}

async function cleanup() {
  const shops = (await db.business.findMany({ where: { ownerId: { in: ids } } })).map((s: { id: string }) => s.id);
  const where = { businessId: { in: shops } };
  await db.orderItem.deleteMany({ where: { order: where } });
  await db.order.deleteMany({ where });
  await db.appointment.deleteMany({ where });
  await db.couponUse.deleteMany({ where: { userId: { in: ids } } });
  await db.coupon.deleteMany({ where });
  await db.review.deleteMany({ where });
  await db.promotion.deleteMany({ where });
  await db.product.deleteMany({ where });
  await db.branch.deleteMany({ where });
  await db.business.deleteMany({ where: { id: { in: shops } } });
  await db.message.deleteMany({ where: { OR: [{ fromId: { in: ids } }, { toId: { in: ids } }] } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

async function main() {
  if (process.env.OTP_DEV !== '1') throw new Error('Solo corre en desarrollo (OTP_DEV=1)');
  const a = await user(1, true);
  const b = await user(2);
  let product = '', service = '', coupon = '', order = '';
  try {
    await step('crear comercio y productos', async () => {
      await call(a.token, 'POST', '/auth/comercio', { name: 'Prueba', category: 'Prueba', slug, address: 'Calle 1', city: 'Prueba' }, 201);
      await call(a.token, 'POST', '/productos', { name: `${word} pan`, price: 1000 }, 201);
      await call(a.token, 'POST', '/productos', { name: `${word} corte`, price: 500, isService: true }, 201);
      const list = (await call(a.token, 'GET', '/mi-comercio')).products;
      product = list.find((p: any) => !p.isService).id;
      service = list.find((p: any) => p.isService).id;
    });
    await step('cupón y pedido', async () => {
      coupon = (await call(a.token, 'POST', '/cupones', { percent: 10, expiresAt: new Date(Date.now() + 864e5).toISOString(), productIds: [product] }, 201)).id;
      const r = await call(b.token, 'POST', '/pedidos', { items: [{ productId: product, qty: 2 }], couponId: coupon }, 201);
      assert.equal(r.total, 1800);
      order = r.id;
      await call(b.token, 'POST', '/pedidos', { items: [{ productId: product, qty: 1 }], couponId: coupon }, 400);
    });
    await step('estados y reseña', async () => {
      await call(b.token, 'POST', `/comercios/${slug}/resenas`, { rating: 5 }, 403);
      await call(a.token, 'PATCH', `/pedidos/${order}`, { status: 'EN_PROCESO' });
      await call(a.token, 'PATCH', `/pedidos/${order}`, { status: 'ENTREGADO' });
      await call(b.token, 'POST', `/comercios/${slug}/resenas`, { rating: 5 }, 201);
    });
    await step('turno', async () => {
      const startsAt = new Date(Date.now() + 2 * 864e5).toISOString();
      const t = await call(b.token, 'POST', '/turnos', { productId: service, startsAt }, 201);
      await call(b.token, 'POST', '/turnos', { productId: service, startsAt }, 409);
      await call(b.token, 'PATCH', `/turnos/${t.id}`, { status: 'CANCELADO' });
    });
    await step('chat cifrado', async () => {
      await call(b.token, 'POST', '/mensajes', { slug, text: 'Hola' }, 201);
      assert.equal((await call(a.token, 'GET', `/mensajes/${b.id}`))[0].text, 'Hola');
    });
    await step('foto en el chat', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const res = await fetch(`http://localhost:3000/api/mensajes/${a.id}/foto`, { method: 'POST', headers: { Authorization: `Bearer ${b.token}`, 'Content-Type': 'image/png' }, body: png });
    assert.equal(res.status, 201);
    const { id } = (await res.json()) as { id: string };
    const got = await fetch(`http://localhost:3000/api/fotos/${id}`, { headers: { Authorization: `Bearer ${a.token}` } });
    assert.deepEqual(Buffer.from(await got.arrayBuffer()), png);
  });
  await step('mapa', async () => {
      await call(a.token, 'PUT', '/mi-comercio/ubicacion', { lat: -34.6, lng: -58.4 });
      assert.equal((await call(b.token, 'GET', `/cercanos?q=${word}&lat=-34.6&lng=-58.4`)).length, 1);
    });
    await step('destacado', async () => {
      const d = await call(a.token, 'POST', '/destacados', { days: 7 }, 201);
      assert.equal(d.amount, 2520);
      await call(b.token, 'PATCH', `/admin/destacados/${d.id}`, { status: 'ACTIVO' }, 403);
      await call(a.token, 'PATCH', `/admin/destacados/${d.id}`, { status: 'ACTIVO' });
      assert.equal((await call(b.token, 'GET', `/buscar?q=${word}`))[0].destacado, true);
    });
    await step('subida y baja de plan', async () => {
      await call(a.token, 'PATCH', `/admin/comercios/${slug}/plan`, { plan: 'STARTER' });
      await call(a.token, 'POST', '/mi-plan/baja', { plan: 'GRATIS' });
      await db.business.update({ where: { slug }, data: { downgradeAt: new Date(0) } });
      await applyDowngrades();
      assert.equal((await call(a.token, 'GET', '/mi-plan')).plan, 'GRATIS');
    });
  } finally {
    await cleanup();
    await db.$disconnect();
  }
  console.log(failed ? `${failed} pasos fallaron` : 'Todo pasó');
  process.exitCode = failed ? 1 : 0;
}
main().catch((e) => { console.error(e.message); process.exit(1); });
