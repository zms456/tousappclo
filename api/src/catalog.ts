import express, { Router, Request, Response, RequestHandler } from 'express';
import { z } from 'zod';
import { db, session } from './auth';
import { parseCsv } from './csv';
import { PLANS } from '../../shared/rules';

export const catalog = Router();

const h = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res).catch(next); };

const owner: RequestHandler = (_req, res, next) => {
  if (!res.locals.user.business) return void res.status(403).json({ error: 'Necesitás una cuenta de comercio' });
  next();
};
const product = z.object({
  name: z.string().trim().min(2).max(100),
  price: z.number().positive().max(999_999_999),
  isService: z.boolean().default(false),
});

async function addProducts(shop: { id: string; plan: keyof typeof PLANS }, items: z.infer<typeof product>[]) {
  return db.$transaction(async (tx) => {
    const count = await tx.product.count({ where: { businessId: shop.id, archived: false } });
    const room = Math.max(0, PLANS[shop.plan].products - count);
    const accepted = items.slice(0, Math.min(room, items.length));
    if (accepted.length) await tx.product.createMany({ data: accepted.map((p) => ({ ...p, businessId: shop.id })) });
    return accepted.length;
  }, { isolationLevel: 'Serializable' });
}

catalog.get('/comercios/:slug', h(async (req, res) => {
  const shop = await db.business.findUnique({
    where: { slug: req.params.slug },
    select: {
      name: true, category: true, slug: true,
      branches: { select: { address: true, city: true } },
      products: { where: { archived: false }, select: { id: true, name: true, price: true, isService: true }, orderBy: { name: 'asc' } },
    },
  });
  if (!shop) return res.status(404).json({ error: 'Comercio no encontrado' });
  res.json(shop);
}));

catalog.get('/buscar', h(async (req, res) => {
  const { q, ciudad } = z.object({ q: z.string().trim().min(2).max(60), ciudad: z.string().trim().max(60).optional() }).parse(req.query);
  const promos: { businessId: string; productId: string | null }[] = await db.promotion.findMany({ where: { status: 'ACTIVO', endsAt: { gt: new Date() } } });
  const boosted = { OR: [
    { id: { in: promos.flatMap((p) => (p.productId ? [p.productId] : [])) } },
    { businessId: { in: promos.filter((p) => !p.productId).map((p) => p.businessId) } },
  ] };
  const search = (extra: object) => db.product.findMany({
    where: {
      AND: extra,
      archived: false,
      name: { contains: q, mode: 'insensitive' },
      ...(ciudad && { business: { branches: { some: { city: { equals: ciudad, mode: 'insensitive' } } } } }),
    },
    select: { id: true, name: true, price: true, isService: true, business: { select: { name: true, slug: true } } },
    orderBy: { name: 'asc' },
    take: 50,
  });
  const top: { id: string }[] = await search(boosted);
  const rest: { id: string }[] = await search({});
  const ids = new Set(top.map((p) => p.id));
  res.json([...top.map((p) => ({ ...p, destacado: true })), ...rest.filter((p) => !ids.has(p.id))].slice(0, 50));
}));

catalog.get('/mi-comercio', session, owner, h(async (_req, res) => {
  const { id, slug } = res.locals.user.business;
  res.json({ slug, products: await db.product.findMany({ where: { businessId: id, archived: false }, orderBy: { name: 'asc' } }) });
}));

catalog.patch('/mi-comercio', session, owner, h(async (req, res) => {
  const data = z.object({ name: z.string().trim().min(2), category: z.string().trim().min(2) }).partial().strict().parse(req.body);
  await db.business.update({ where: { id: res.locals.user.business.id }, data });
  res.json({ ok: true });
}));

catalog.post('/productos', session, owner, h(async (req, res) => {
  const added = await addProducts(res.locals.user.business, [product.parse(req.body)]);
  if (!added) return res.status(403).json({ error: 'Llegaste al límite de productos de tu plan' });
  res.status(201).json({ ok: true });
}));

catalog.patch('/productos/:id', session, owner, h(async (req, res) => {
  const data = z.object({ name: z.string().trim().min(2).max(100), price: z.number().positive().max(999_999_999), isService: z.boolean() }).partial().strict().parse(req.body);
  const r = await db.product.updateMany({ where: { id: req.params.id, businessId: res.locals.user.business.id }, data });
  if (!r.count) return res.status(404).json({ error: 'Producto no encontrado' });
  res.json({ ok: true });
}));

catalog.delete('/productos/:id', session, owner, h(async (req, res) => {
  const r = await db.product.deleteMany({ where: { id: req.params.id, businessId: res.locals.user.business.id } });
  if (!r.count) return res.status(404).json({ error: 'Producto no encontrado' });
  res.json({ ok: true });
}));

catalog.post('/productos/importar', session, owner, express.text({ type: 'text/csv', limit: '500kb' }), h(async (req, res) => {
  if (typeof req.body !== 'string') return res.status(400).json({ error: 'Enviá un archivo CSV' });
  const [head, ...rows] = parseCsv(req.body);
  if (head?.join(',').trim().toLowerCase() !== 'nombre,precio,tipo') return res.status(400).json({ error: 'Columnas esperadas: nombre, precio, tipo' });
  const valid: { row: number; data: z.infer<typeof product> }[] = [];
  const errors: { row: number; error: string }[] = [];
  rows.forEach(([name = '', price = '', kind = ''], i) => {
    const row = i + 2;
    if (!name && !price && !kind) return;
    const type = kind.trim().toLowerCase();
    // Sin separador de miles: 1500 o 1500,50
    const parsed = product.safeParse({ name, price: /^\d+([.,]\d{1,2})?$/.test(price.trim()) ? Number(price.trim().replace(',', '.')) : NaN, isService: type === 'servicio' });
    if (!parsed.success || !['producto', 'servicio'].includes(type)) errors.push({ row, error: 'Revisá nombre, precio (ej. 1500,50) y tipo (producto o servicio)' });
    else valid.push({ row, data: parsed.data });
  });
  const added = await addProducts(res.locals.user.business, valid.map((v) => v.data));
  for (const v of valid.slice(added)) errors.push({ row: v.row, error: 'Supera el límite de tu plan' });
  res.json({ added, errors });
}));
