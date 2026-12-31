import { randomBytes, randomInt, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const derive = promisify(scrypt) as (p: string, s: string, n: number) => Promise<Buffer>;

export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');
export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
export async function hashPassword(p: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await derive(p, salt, 64)).toString('hex')}`;
}
export async function checkPassword(p: string, stored: string) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(await derive(p, salt, 64), Buffer.from(hash, 'hex'));
}
