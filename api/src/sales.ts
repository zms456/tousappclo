import { Router, Request, Response, RequestHandler } from 'express';
import { z } from 'zod';
import { db, session } from './auth';
import { PLANS, ORDER_NEXT, APPOINTMENT_NEXT, buyerCanCancelOrder, buyerCanChangeAppointment, totalWithCoupon } from '../../shared/rules';

export const sales = Router();

const h = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res).catch(next); };
const fail = (res: Response, status: number, error: string) => res.status(status).json({ error });
const mine = (res: Response): string | undefined => res.locals.user.business?.id;
const future = z.string().datetime({ offset: true }).transform((v) => new Date(v)).refine((d) => d > new Date());

async function findCoupon(id: string | undefined, businessId: string, userId: string) {
  if (!id) return null;
  const c = await db.coupon.findFirst({ where: { id, businessId, expiresAt: { gt: new Date() } } });
  const used = c && (await db.couponUse.findUnique({ where: { couponId_userId: { couponId: id, userId } } }));
  return c && !used ? c : false;
}

// Sin duración definida por servicio, cada turno ocupa 30 minutos
const overlapping = (businessId: string, start: Date, exceptId?: string) => ({
  businessId, status: 'AGENDADO' as const, ...(exceptId && { id: { not: exceptId } }),
  startsAt: { gt: new Date(start.getTime() - 30 * 60_000), lt: new Date(start.getTime() + 30 * 60_000) },
});

// Mes calendario de Argentina (UTC-3)
function monthRange(date: Date) {
  const local = new Date(date.getTime() - 3 * 3600_000);
  const at = (m: number) => new Date(Date.UTC(local.getUTCFullYear(), m, 1, 3));
  return { gte: at(local.getUTCMonth()), lt: at(local.getUTCMonth() + 1) };
}

sales.post('/cupones', session, h(async (req, res) => {
  const businessId = mine(res);
  if (!businessId) return fail(res, 403, 'Necesitás una cuenta de comercio');
  const b = z.object({ percent: z.number().int().min(1).max(100), expiresAt: future, productIds: z.array(z.string()).min(1).max(100) }).parse(req.body);
  const owned = await db.product.count({ where: { id: { in: b.productIds }, businessId } });
  if (owned !== new Set(b.productIds).size) return fail(res, 400, 'Hay productos que no son tuyos');
  const coupon = await db.coupon.create({ data: { ...b, businessId } });
  res.status(201).json({ id: coupon.id });
}));

sales.post('/pedidos', session, h(async (req, res) => {
  const b = z.object({ items: z.array(z.object({ productId: z.string(), qty: z.number().int().min(1).max(100) })).min(1).max(50), couponId: z.string().optional() }).parse(req.body);
  const products = await db.product.findMany({ where: { id: { in: b.items.map((i) => i.productId) }, isService: false, archived: false } });
  const items = b.items.flatMap((i) => {
    const p = products.find((x: { id: string }) => x.id === i.productId);
    return p ? [{ productId: p.id, name: p.name, price: Number(p.price), qty: i.qty }] : [];
  });
  const businessId = products[0]?.businessId;
  if (!businessId || items.length !== b.items.length || products.some((p: { businessId: string }) => p.businessId !== businessId)) return fail(res, 400, 'Revisá los productos: tienen que existir, no ser servicios y ser de un mismo comercio');
  if (businessId === mine(res)) return fail(res, 400, 'No podés comprar en tu propio comercio');
  const userId: string = res.locals.user.id;
  const coupon = await findCoupon(b.couponId, businessId, userId);
  if (coupon === false) return fail(res, 400, 'Cupón no disponible');
  const total = totalWithCoupon(items, coupon?.percent, coupon?.productIds);
  const order = await db.$transaction(async (tx) => {
    if (coupon) await tx.couponUse.create({ data: { couponId: coupon.id, userId } });
    return tx.order.create({ data: { buyerId: userId, businessId, total, couponId: coupon?.id, items: { create: items } } });
  });
  res.status(201).json({ id: order.id, total });
}));

sales.get('/pedidos', session, h(async (req, res) => {
  const where = req.query.como === 'comercio' ? { businessId: mine(res) ?? '' } : { buyerId: res.locals.user.id };
  res.json(await db.order.findMany({ where, include: { items: true }, orderBy: { createdAt: 'desc' }, take: 100 }));
}));

sales.patch('/pedidos/:id', session, h(async (req, res) => {
  const { status } = z.object({ status: z.enum(['EN_PROCESO', 'ENTREGADO', 'CANCELADO']) }).parse(req.body);
  const order = await db.order.findUnique({ where: { id: req.params.id } });
  const isShop = order && order.businessId === mine(res);
  if (!order || (!isShop && order.buyerId !== res.locals.user.id)) return fail(res, 404, 'Pedido no encontrado');
  const allowed = isShop ? ORDER_NEXT[order.status as keyof typeof ORDER_NEXT].includes(status) : status === 'CANCELADO' && buyerCanCancelOrder(order.status);
  if (!allowed) return fail(res, 409, 'Ese cambio no está permitido');
  const r = await db.order.updateMany({ where: { id: order.id, status: order.status }, data: { status } });
  if (!r.count) return fail(res, 409, 'El pedido cambió, volvé a consultarlo');
  res.json({ ok: true });
}));

sales.post('/turnos', session, h(async (req, res) => {
  const b = z.object({ productId: z.string(), startsAt: future, couponId: z.string().optional() }).parse(req.body);
  const p = await db.product.findFirst({ where: { id: b.productId, isService: true, archived: false }, include: { business: true } });
  if (!p) return fail(res, 404, 'Servicio no encontrado');
  if (p.businessId === mine(res)) return fail(res, 400, 'No podés reservar en tu propio comercio');
  const userId: string = res.locals.user.id;
  const coupon = await findCoupon(b.couponId, p.businessId, userId);
  if (coupon === false) return fail(res, 400, 'Cupón no disponible');
  const price = totalWithCoupon([{ productId: p.id, price: Number(p.price), qty: 1 }], coupon?.percent, coupon?.productIds);
  const created = await db.$transaction(async (tx) => {
    if (await tx.appointment.count({ where: overlapping(p.businessId, b.startsAt) })) return 'ocupado' as const;
    const count = await tx.appointment.count({ where: { businessId: p.businessId, status: { not: 'CANCELADO' }, startsAt: monthRange(b.startsAt) } });
    if (count >= PLANS[p.business.plan as keyof typeof PLANS].bookingsPerMonth) return null;
    if (coupon) await tx.couponUse.create({ data: { couponId: coupon.id, userId } });
    return tx.appointment.create({ data: { buyerId: userId, businessId: p.businessId, productId: p.id, startsAt: b.startsAt, price, couponId: coupon?.id } });
  }, { isolationLevel: 'Serializable' });
  if (created === 'ocupado') return fail(res, 409, 'Ese horario ya está reservado');
  if (!created) return fail(res, 409, 'El comercio no tiene más turnos ese mes');
  res.status(201).json({ id: created.id, price });
}));

sales.get('/turnos', session, h(async (req, res) => {
  const where = req.query.como === 'comercio' ? { businessId: mine(res) ?? '' } : { buyerId: res.locals.user.id };
  res.json(await db.appointment.findMany({ where, orderBy: { startsAt: 'desc' }, take: 100 }));
}));

sales.patch('/turnos/:id', session, h(async (req, res) => {
  const b = z.object({ status: z.enum(['TERMINADO', 'CANCELADO', 'NO_ASISTIO']).optional(), startsAt: future.optional() })
    .refine((v) => !v.status !== !v.startsAt).parse(req.body);
  const a = await db.appointment.findUnique({ where: { id: req.params.id } });
  const isShop = a && a.businessId === mine(res);
  if (!a || (!isShop && a.buyerId !== res.locals.user.id)) return fail(res, 404, 'Turno no encontrado');
  if (isShop) {
    if (!b.status || !APPOINTMENT_NEXT[a.status as keyof typeof APPOINTMENT_NEXT].includes(b.status)) return fail(res, 409, 'Ese cambio no está permitido');
    if (b.status !== 'CANCELADO' && a.startsAt > new Date()) return fail(res, 409, 'El turno todavía no empezó');
  } else {
    if ((b.status && b.status !== 'CANCELADO') || !buyerCanChangeAppointment(a.status, a.startsAt)) return fail(res, 409, 'Solo se puede cambiar o cancelar hasta 3 horas antes');
    // Cambiar de mes saltearía el límite del plan
    if (b.startsAt && monthRange(b.startsAt).gte.getTime() !== monthRange(a.startsAt).gte.getTime()) return fail(res, 409, 'Para otro mes, cancelá y reservá de nuevo');
  }
  const r = await db.$transaction(async (tx) => {
    if (b.startsAt && (await tx.appointment.count({ where: overlapping(a.businessId, b.startsAt, a.id) }))) return null;
    return tx.appointment.updateMany({ where: { id: a.id, status: a.status }, data: b });
  }, { isolationLevel: 'Serializable' });
  if (!r) return fail(res, 409, 'Ese horario ya está reservado');
  if (!r.count) return fail(res, 409, 'El turno cambió, volvé a consultarlo');
  res.json({ ok: true });
}));

sales.post('/comercios/:slug/resenas', session, h(async (req, res) => {
  const b = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(500).default('') }).parse(req.body);
  const shop = await db.business.findUnique({ where: { slug: req.params.slug } });
  if (!shop) return fail(res, 404, 'Comercio no encontrado');
  const userId: string = res.locals.user.id;
  const bought = (await db.order.count({ where: { buyerId: userId, businessId: shop.id, status: 'ENTREGADO' } }))
    + (await db.appointment.count({ where: { buyerId: userId, businessId: shop.id, status: 'TERMINADO' } }));
  if (!bought) return fail(res, 403, 'Solo pueden opinar quienes compraron o se atendieron');
  await db.review.create({ data: { ...b, userId, businessId: shop.id } });
  res.status(201).json({ ok: true });
}));

sales.get('/comercios/:slug/resenas', h(async (req, res) => {
  const shop = await db.business.findUnique({ where: { slug: req.params.slug } });
  if (!shop) return fail(res, 404, 'Comercio no encontrado');
  res.json(await db.review.findMany({ where: { businessId: shop.id }, select: { rating: true, comment: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 100 }));
}));
