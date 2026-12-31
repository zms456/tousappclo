import { Router, Request, Response, RequestHandler } from 'express';
import { z } from 'zod';
import { db, session } from './auth';
import { encrypt, decrypt } from './cipher';
import { notify } from './realtime';

export const chat = Router();

const h = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res).catch(next); };
const fail = (res: Response, status: number, error: string) => res.status(status).json({ error });
const id = z.string().min(1).max(40);

const blocked = (a: string, b: string) =>
  db.block.count({ where: { OR: [{ userId: a, blockedId: b }, { userId: b, blockedId: a }] } });

// Compara los números y no guarda los de personas sin cuenta.
chat.post('/contactos/sincronizar', session, h(async (req, res) => {
  const { phones } = z.object({ phones: z.array(z.string().regex(/^\+\d{8,15}$/)).max(1000) }).parse(req.body);
  const me: string = res.locals.user.id;
  const blocks: { userId: string; blockedId: string }[] = await db.block.findMany({ where: { OR: [{ userId: me }, { blockedId: me }] } });
  const hidden = new Set(blocks.flatMap((b) => [b.userId, b.blockedId]));
  const found: { id: string; phone: string; business: { name: string; slug: string } | null }[] = await db.user.findMany({
    where: { phone: { in: phones }, id: { not: me }, phoneVerifiedAt: { not: null } },
    select: { id: true, phone: true, business: { select: { name: true, slug: true } } },
  });
  const visible = found.filter((u) => !hidden.has(u.id));
  await db.$transaction([
    db.contact.deleteMany({ where: { userId: me } }),
    db.contact.createMany({ data: visible.map((u) => ({ userId: me, contactId: u.id })) }),
  ]);
  res.json(visible);
}));

chat.post('/mensajes', session, h(async (req, res) => {
  const b = z.object({ to: id.optional(), slug: z.string().max(40).optional(), text: z.string().trim().min(1).max(2000) })
    .refine((v) => !v.to !== !v.slug).parse(req.body);
  const me: string = res.locals.user.id;
  const to = b.to ?? (await db.business.findUnique({ where: { slug: b.slug } }))?.ownerId;
  if (!to || to === me || (await blocked(me, to))) return fail(res, 403, 'No podés escribir a este usuario');
  const allowed = (await db.business.count({ where: { ownerId: to } }))
    || (await db.contact.count({ where: { userId: me, contactId: to } }))
    || (await db.message.count({ where: { fromId: to, toId: me } }));
  if (!allowed) return fail(res, 403, 'No podés escribir a este usuario');
  const msg = await db.message.create({ data: { fromId: me, toId: to, body: encrypt(b.text, `${me}:${to}`) } });
  notify(to, me);
  res.status(201).json({ id: msg.id, to });
}));

chat.get('/mensajes/:userId', session, h(async (req, res) => {
  const me: string = res.locals.user.id;
  const other = id.parse(req.params.userId);
  const rows: { id: string; fromId: string; toId: string; body: string; createdAt: Date }[] = await db.message.findMany({
    where: { OR: [{ fromId: me, toId: other }, { fromId: other, toId: me }] },
    orderBy: { createdAt: 'desc' }, take: 100,
  });
  res.json(rows.reverse().map((m) => ({ id: m.id, from: m.fromId, text: decrypt(m.body, `${m.fromId}:${m.toId}`), createdAt: m.createdAt })));
}));

chat.post('/bloqueos', session, h(async (req, res) => {
  const { userId } = z.object({ userId: id }).parse(req.body);
  const me: string = res.locals.user.id;
  await db.block.upsert({ where: { userId_blockedId: { userId: me, blockedId: userId } }, create: { userId: me, blockedId: userId }, update: {} });
  await db.contact.deleteMany({ where: { OR: [{ userId: me, contactId: userId }, { userId, contactId: me }] } });
  res.json({ ok: true });
}));

chat.post('/reportes', session, h(async (req, res) => {
  const b = z.object({ userId: id, reason: z.string().trim().min(3).max(500) }).parse(req.body);
  if (!(await db.user.count({ where: { id: b.userId } }))) return fail(res, 404, 'Usuario no encontrado');
  await db.report.create({ data: { reporterId: res.locals.user.id, reportedId: b.userId, reason: b.reason } });
  res.status(201).json({ ok: true });
}));

chat.get('/conversaciones', session, h(async (_req, res) => {
  const me: string = res.locals.user.id;
  const rows: { fromId: string; toId: string }[] = await db.message.findMany({ where: { OR: [{ fromId: me }, { toId: me }] }, orderBy: { createdAt: 'desc' }, take: 500, select: { fromId: true, toId: true } });
  const contacts: { contactId: string }[] = await db.contact.findMany({ where: { userId: me } });
  const ids = [...new Set([...rows.map((m) => (m.fromId === me ? m.toId : m.fromId)), ...contacts.map((c) => c.contactId)])];
  const users: { id: string; phone: string; business: { name: string } | null }[] = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, phone: true, business: { select: { name: true } } } });
  res.json(ids.flatMap((i) => users.filter((u) => u.id === i).map((u) => ({ id: u.id, name: u.business?.name ?? u.phone }))));
}));
