import { Router, RequestHandler } from 'express';
import { z } from 'zod';
import { db, session } from './auth';
import { pickRandom } from './limits';
import { PLANS } from '../../shared/rules';

export const downgrade = Router();

const owner: RequestHandler = (_req, res, next) =>
  (res.locals.user.business ? next() : void res.status(403).json({ error: 'Necesitás una cuenta de comercio' }));
const h = (fn: RequestHandler): RequestHandler => (req, res, next) => { Promise.resolve(fn(req, res, next)).catch(next); };

downgrade.get('/mi-plan', session, owner, (_req, res) => {
  const { plan, downgradeTo, downgradeAt } = res.locals.user.business;
  res.json({ plan, downgradeTo, downgradeAt });
});

downgrade.post('/mi-plan/baja', session, owner, h(async (req, res) => {
  const { plan } = z.object({ plan: z.enum(['GRATIS', 'STARTER']) }).parse(req.body);
  const shop = res.locals.user.business;
  if (PLANS[plan].price >= PLANS[shop.plan as keyof typeof PLANS].price) return void res.status(409).json({ error: 'Elegí un plan más bajo que el actual' });
  const downgradeAt = new Date(Date.now() + 24 * 3600_000);
  await db.business.update({ where: { id: shop.id }, data: { downgradeTo: plan, downgradeAt } });
  res.json({ downgradeAt });
}));

downgrade.delete('/mi-plan/baja', session, owner, h(async (_req, res) => {
  await db.business.update({ where: { id: res.locals.user.business.id }, data: { downgradeTo: null, downgradeAt: null } });
  res.json({ ok: true });
}));

downgrade.get('/mi-comercio/productos.csv', session, owner, h(async (_req, res) => {
  const list: { name: string; price: unknown; isService: boolean }[] = await db.product.findMany({ where: { businessId: res.locals.user.business.id } });
  // El apóstrofo evita que una planilla ejecute fórmulas
  const cell = (v: string) => `"${(/^[=+\-@]/.test(v) ? "'" + v : v).replace(/"/g, '""')}"`;
  const lines = list.map((p) => [cell(p.name), String(p.price).replace('.', ','), p.isService ? 'servicio' : 'producto'].join(';'));
  res.type('text/csv').send('\uFEFFnombre;precio;tipo\n' + lines.join('\n'));
}));

// Los productos que sobran se ocultan (no se borran), así se recuperan al volver a subir de plan
export async function applyDowngrades(now = new Date()) {
  const due: { id: string; downgradeTo: 'GRATIS' | 'STARTER' }[] = await db.business.findMany({ where: { downgradeAt: { lte: now }, downgradeTo: { not: null } } });
  for (const shop of due) {
    const limits = PLANS[shop.downgradeTo];
    await db.$transaction(async (tx) => {
      const claimed = await tx.business.updateMany({ where: { id: shop.id, downgradeAt: { lte: now } }, data: { plan: shop.downgradeTo, downgradeTo: null, downgradeAt: null } });
      if (!claimed.count) return;
      if (Number.isFinite(limits.products)) {
        const products: { id: string }[] = await tx.product.findMany({ where: { businessId: shop.id, archived: false }, select: { id: true } });
        const keep = pickRandom(products, limits.products).map((p) => p.id);
        await tx.product.updateMany({ where: { businessId: shop.id, id: { notIn: keep } }, data: { archived: true } });
      }
      if (Number.isFinite(limits.bookingsPerMonth)) {
        // Este mes se respeta; desde el próximo quedan 15 por mes (hora argentina)
        const local = new Date(now.getTime() - 3 * 3600_000);
        const next = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 1, 3));
        const future: { id: string; startsAt: Date }[] = await tx.appointment.findMany({ where: { businessId: shop.id, status: 'AGENDADO', startsAt: { gte: next } }, select: { id: true, startsAt: true } });
        const months = new Map<string, string[]>();
        for (const a of future) {
          const month = new Date(a.startsAt.getTime() - 3 * 3600_000).toISOString().slice(0, 7);
          months.set(month, [...(months.get(month) ?? []), a.id]);
        }
        const drop = [...months.values()].flatMap((ids) => {
          const keep = new Set(pickRandom(ids, limits.bookingsPerMonth));
          return ids.filter((i) => !keep.has(i));
        });
        await tx.appointment.updateMany({ where: { id: { in: drop } }, data: { status: 'CANCELADO' } });
      }
    });
  }
}
