import { Router, Request, Response, NextFunction, RequestHandler } from 'express';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { closeSession, closeUser } from './realtime';
import { sha256, newToken, newCode, hashPassword, checkPassword } from './security';

export const db = new PrismaClient();
export const auth = Router();

type Channel = 'SMS' | 'EMAIL' | 'RESET';
const phone = z.string().regex(/^\+\d{8,15}$/);
const password = z.string().min(8).max(128);
const code = z.string().regex(/^\d{6}$/);
const business = z.object({
  name: z.string().min(2), category: z.string().min(2), slug: z.string().regex(/^[a-z0-9-]{3,40}$/),
  address: z.string().min(3), city: z.string().min(2),
});

const h = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next: NextFunction) => { fn(req, res).catch(next); };

// Proveedores de SMS y mail a confirmar. El código solo se muestra en desarrollo.
async function send(channel: Channel, to: string, value: string) {
  if (process.env.OTP_DEV !== '1') throw new Error('Falta configurar el proveedor de envío');
  console.log(`[DEV] ${channel} ${to}: ${value}`);
}

async function issue(user: { id: string; phone: string; email: string }, channel: Channel) {
  const prev = await db.otpCode.findUnique({ where: { userId_channel: { userId: user.id, channel } } });
  if (prev && Date.now() - prev.sentAt.getTime() < 60_000) return;
  const value = newCode();
  const data = { codeHash: sha256(value), expiresAt: new Date(Date.now() + 600_000), attempts: 0, sentAt: new Date() };
  await db.otpCode.upsert({ where: { userId_channel: { userId: user.id, channel } }, create: { userId: user.id, channel, ...data }, update: data });
  await send(channel, channel === 'EMAIL' ? user.email : user.phone, value);
}

async function consume(userId: string, channel: Channel, value: string) {
  const counted = await db.otpCode.updateMany({
    where: { userId, channel, attempts: { lt: 5 }, expiresAt: { gt: new Date() } },
    data: { attempts: { increment: 1 } },
  });
  if (!counted.count) return false;
  const used = await db.otpCode.deleteMany({ where: { userId, channel, codeHash: sha256(value) } });
  return used.count === 1;
}

export const session: RequestHandler = (req, res, next) => {
  const token = req.headers.authorization?.replace(/^Bearer /, '');
  if (!token) return void res.status(401).json({ error: 'Iniciá sesión' });
  db.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: { include: { business: true } } } })
    .then((s) => {
      if (!s) return void res.status(401).json({ error: 'Sesión inválida' });
      res.locals.user = s.user;
      res.locals.tokenHash = s.tokenHash;
      next();
    }).catch(next);
};

auth.post('/registro', h(async (req, res) => {
  const b = z.object({ phone, email: z.string().email().toLowerCase(), password, business: business.optional() }).parse(req.body);
  const exists = await db.user.findFirst({ where: { OR: [{ phone: b.phone }, { email: b.email }] } });
  if (exists) return res.status(409).json({ error: 'El teléfono o el mail ya están registrados' });
  const { address, city, ...shop } = b.business ?? { address: '', city: '' };
  const user = await db.user.create({ data: {
    phone: b.phone, email: b.email, passwordHash: await hashPassword(b.password),
    ...(b.business && { business: { create: { ...(shop as { name: string; category: string; slug: string }), branches: { create: { address, city } } } } }),
  } });
  await issue(user, 'SMS');
  await issue(user, 'EMAIL');
  res.status(201).json({ ok: true });
}));

auth.post('/verificar', h(async (req, res) => {
  const b = z.object({ phone, channel: z.enum(['SMS', 'EMAIL']), code }).parse(req.body);
  const user = await db.user.findUnique({ where: { phone: b.phone } });
  if (!user || !(await consume(user.id, b.channel, b.code))) return res.status(400).json({ error: 'Código inválido o vencido' });
  await db.user.update({ where: { id: user.id }, data: b.channel === 'SMS' ? { phoneVerifiedAt: new Date() } : { emailVerifiedAt: new Date() } });
  res.json({ ok: true });
}));

auth.post('/reenviar', h(async (req, res) => {
  const b = z.object({ phone, channel: z.enum(['SMS', 'EMAIL', 'RESET']) }).parse(req.body);
  const user = await db.user.findUnique({ where: { phone: b.phone } });
  if (user) await issue(user, b.channel);
  res.json({ ok: true });
}));

auth.post('/ingresar', h(async (req, res) => {
  const b = z.object({ phone, password }).parse(req.body);
  const user = await db.user.findUnique({ where: { phone: b.phone } });
  if (!user || !(await checkPassword(b.password, user.passwordHash))) return res.status(401).json({ error: 'Datos incorrectos' });
  if (!user.phoneVerifiedAt || !user.emailVerifiedAt) return res.status(403).json({ error: 'Verificá tu teléfono y tu mail' });
  const token = newToken();
  await db.session.create({ data: { tokenHash: sha256(token), userId: user.id } });
  res.json({ token });
}));

auth.post('/clave', h(async (req, res) => {
  const b = z.object({ phone, code, password }).parse(req.body);
  const user = await db.user.findUnique({ where: { phone: b.phone } });
  if (!user || !(await consume(user.id, 'RESET', b.code))) return res.status(400).json({ error: 'Código inválido o vencido' });
  await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(b.password) } });
  await db.session.deleteMany({ where: { userId: user.id } });
  closeUser(user.id);
  res.json({ ok: true });
}));

auth.get('/yo', session, h(async (_req, res) => {
  res.json({ isAdmin: res.locals.user.isAdmin });
}));

auth.post('/salir', session, h(async (_req, res) => {
  await db.session.delete({ where: { tokenHash: res.locals.tokenHash } });
  closeSession(res.locals.tokenHash);
  res.json({ ok: true });
}));

auth.post('/comercio', session, h(async (req, res) => {
  if (res.locals.user.business) return res.status(409).json({ error: 'Ya sos comercio' });
  const { address, city, ...shop } = business.parse(req.body);
  await db.business.create({ data: { ...(shop as { name: string; category: string; slug: string }), ownerId: res.locals.user.id, branches: { create: { address, city } } } });
  res.status(201).json({ ok: true });
}));
