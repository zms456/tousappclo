import express from 'express';
import { z, ZodError } from 'zod';
import { auth } from './auth';
import { catalog } from './catalog';
import { sales } from './sales';
import { chat } from './chat';
import { billing } from './billing';
import { promotionPrice } from '../../shared/rules';

const app = express();
app.use(express.json());
app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.post('/api/destacados/cotizacion', (req, res) => {
  const body = z.object({ days: z.number().int().min(1).max(45) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Los días van de 1 a 45' });
  res.json({ amount: promotionPrice(body.data.days), currency: 'ARS' });
});
app.use('/api/auth', auth);
app.use('/api', catalog);
app.use('/api', sales);
app.use('/api', chat);
app.use('/api', billing);
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof ZodError) return void res.status(400).json({ error: 'Datos inválidos' });
  if ((err as { code?: string }).code === 'P2002') return void res.status(409).json({ error: 'Ese dato ya está en uso' });
  if ((err as { code?: string }).code === 'P2034') return void res.status(409).json({ error: 'Probá de nuevo' });
  console.error(err instanceof Error ? err.name : 'Error');
  res.status(500).json({ error: 'Error interno' });
});
app.listen(3000);
