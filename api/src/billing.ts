import { Router, Request, Response, RequestHandler } from 'express';
import { z } from 'zod';
import { db, session } from './auth';
import { PLANS, promotionPrice } from '../../shared/rules';

export const billing = Router();

const h = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res).catch(next); };
const fail = (res: Response, status: number, error: string) => res.status(status).json({ error });
const owner: RequestHandler = (_req, res, next) => (res.locals.user.business ? next() : void fail(res, 403, 'Necesitás una cuenta de comercio'));
const admin: RequestHandler = (_req, res, next) => (res.locals.user.isAdmin ? next() : void fail(res, 403, 'Sin permiso'));

billing.get('/planes', (_req, res) => {
  res.json(Object.entries(PLANS).map(([name, p]) => ({ name, price: p.price })));
});

billing.post('/destacados', session, owner, h(async (req, res) => {
  const b = z.object({ days: z.number().int().min(1).max(45), productId: z.string().optional(), branchId: z.string().optional() }).parse(req.body);
  const businessId: string = res.locals.user.business.id;
  if (b.productId && !(await db.product.count({ where: { id: b.productId, businessId } }))) return fail(res, 404, 'Producto no encontrado');
  if (b.branchId && !(await db.branch.count({ where: { id: b.branchId, businessId } }))) return fail(res, 404, 'Sucursal no encontrada');
  const p = await db.promotion.create({ data: { ...b, businessId, amount: promotionPrice(b.days) } });
  res.status(201).json({ id: p.id, amount: p.amount, status: p.status });
}));

billing.get('/mis-destacados', session, owner, h(async (_req, res) => {
  const list: { status: string; endsAt: Date | null }[] = await db.promotion.findMany({ where: { businessId: res.locals.user.business.id } });
  res.json(list.map((p) => ({ ...p, status: p.status === 'ACTIVO' && p.endsAt && p.endsAt <= new Date() ? 'VENCIDO' : p.status })));
}));

billing.delete('/destacados/:id', session, owner, h(async (req, res) => {
  const r = await db.promotion.updateMany({ where: { id: req.params.id, businessId: res.locals.user.business.id, status: 'PENDIENTE' }, data: { status: 'CANCELADO' } });
  if (!r.count) return fail(res, 409, 'Solo se cancelan destacados pendientes');
  res.json({ ok: true });
}));

billing.get('/admin/destacados', session, admin, h(async (_req, res) => {
  res.json(await db.promotion.findMany({ where: { status: 'PENDIENTE' } }));
}));

// Aprobación manual hasta integrar Getnet
billing.patch('/admin/destacados/:id', session, admin, h(async (req, res) => {
  const { status } = z.object({ status: z.enum(['ACTIVO', 'RECHAZADO']) }).parse(req.body);
  const p = await db.promotion.findUnique({ where: { id: req.params.id } });
  if (!p || p.status !== 'PENDIENTE') return fail(res, 409, 'No está pendiente');
  const startsAt = new Date();
  const dates = status === 'ACTIVO' ? { startsAt, endsAt: new Date(startsAt.getTime() + p.days * 86_400_000) } : {};
  const done = await db.$transaction(async (tx) => {
    const r = await tx.promotion.updateMany({ where: { id: p.id, status: 'PENDIENTE' }, data: { status, ...dates } });
    if (r.count) await tx.auditLog.create({ data: { actorId: res.locals.user.id, action: `destacado ${p.id}: ${status}` } });
    return r.count;
  });
  if (!done) return fail(res, 409, 'No está pendiente');
  res.json({ ok: true });
}));

// Solo subidas: las bajas requieren aplicar las reglas de 24 horas y límites
billing.patch('/admin/comercios/:slug/plan', session, admin, h(async (req, res) => {
  const { plan } = z.object({ plan: z.enum(['STARTER', 'PREMIUM']) }).parse(req.body);
  const shop = await db.business.findUnique({ where: { slug: req.params.slug } });
  if (!shop) return fail(res, 404, 'Comercio no encontrado');
  if (PLANS[plan].price <= PLANS[shop.plan as keyof typeof PLANS].price) return fail(res, 409, 'Solo se puede subir de plan');
  await db.$transaction([
    db.business.update({ where: { id: shop.id }, data: { plan, downgradeTo: null, downgradeAt: null } }),
    db.product.updateMany({ where: { businessId: shop.id }, data: { archived: false } }),
    db.auditLog.create({ data: { actorId: res.locals.user.id, action: `plan ${shop.id}: ${shop.plan} a ${plan}` } }),
  ]);
  res.json({ ok: true });
}));

billing.get('/admin/reportes', session, admin, h(async (_req, res) => {
  res.json(await db.report.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }));
}));
