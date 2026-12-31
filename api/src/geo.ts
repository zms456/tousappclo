import { Router, RequestHandler } from 'express';
import { z } from 'zod';
import { db, session } from './auth';

export const geo = Router();
const h = (fn: RequestHandler): RequestHandler => (req, res, next) => { Promise.resolve(fn(req, res, next)).catch(next); };
const lat = z.coerce.number().min(-90).max(90);
const lng = z.coerce.number().min(-180).max(180);

geo.put('/mi-comercio/ubicacion', session, h(async (req, res) => {
  const shop = res.locals.user.business;
  if (!shop) return void res.status(403).json({ error: 'Necesitás una cuenta de comercio' });
  const b = z.object({ lat, lng }).parse(req.body);
  const branch = await db.branch.findFirst({ where: { businessId: shop.id }, orderBy: { id: 'asc' } });
  if (!branch) return void res.status(404).json({ error: 'No tenés una sucursal cargada' });
  await db.$executeRaw`UPDATE "Branch" SET location = ST_SetSRID(ST_MakePoint(${b.lng}, ${b.lat}), 4326)::geography WHERE id = ${branch.id}`;
  res.json({ ok: true });
}));

// Solo al buscar un producto o servicio
geo.get('/cercanos', h(async (req, res) => {
  const b = z.object({ q: z.string().trim().min(2).max(60), lat, lng, km: z.coerce.number().min(1).max(50).default(5) }).parse(req.query);
  const like = `%${b.q.replace(/[\\%_]/g, '\\$&')}%`;
  res.json(await db.$queryRaw`
    SELECT bu.name, bu.slug, br.address,
      ST_Y(br.location::geometry) AS lat, ST_X(br.location::geometry) AS lng,
      ROUND(ST_Distance(br.location, ST_SetSRID(ST_MakePoint(${b.lng}, ${b.lat}), 4326)::geography))::int AS metros
    FROM "Branch" br JOIN "Business" bu ON bu.id = br."businessId"
    WHERE ST_DWithin(br.location, ST_SetSRID(ST_MakePoint(${b.lng}, ${b.lat}), 4326)::geography, ${b.km * 1000})
      AND EXISTS (SELECT 1 FROM "Product" p WHERE p."businessId" = bu.id AND p.archived = false AND p.name ILIKE ${like})
    ORDER BY metros LIMIT 50`);
}));
