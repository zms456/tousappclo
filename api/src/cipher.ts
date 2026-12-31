import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function key() {
  const k = Buffer.from(process.env.MESSAGE_KEY ?? '', 'base64');
  if (k.length !== 32) throw new Error('Falta MESSAGE_KEY de 32 bytes');
  return k;
}
export function encrypt(text: string, context: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv).setAAD(Buffer.from(context));
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64');
}
export function decrypt(stored: string, context: string) {
  const raw = Buffer.from(stored, 'base64');
  const d = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(context));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
}
