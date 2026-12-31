import { randomInt } from 'node:crypto';
import { RequestHandler } from 'express';

// En memoria: alcanza para un solo servidor
export function rateLimit(max: number, windowMs: number): RequestHandler {
  const hits = new Map<string, { count: number; reset: number }>();
  setInterval(() => hits.forEach((v, k) => v.reset <= Date.now() && hits.delete(k)), windowMs).unref();
  return (req, res, next) => {
    const key = req.ip ?? '';
    let h = hits.get(key);
    if (!h || h.reset <= Date.now()) hits.set(key, (h = { count: 0, reset: Date.now() + windowMs }));
    if (++h.count > max) return void res.status(429).json({ error: 'Demasiados intentos, esperá unos minutos' });
    next();
  };
}

export function pickRandom<T>(list: T[], n: number): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, n);
}
