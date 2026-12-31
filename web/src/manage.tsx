import { FormEvent, useEffect, useState } from 'react';
import { api, ars } from './api';

function useRun() {
  const [msg, setMsg] = useState('');
  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); } catch (e) { setMsg((e as Error).message); }
  };
  return { msg, setMsg, run };
}
const data = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); return new FormData(e.currentTarget); };

export function Recover() {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const { msg, setMsg, run } = useRun();
  if (!open) return <button onClick={() => setOpen(true)}>Olvidé mi contraseña</button>;
  return (
    <>
      <form onSubmit={(e) => { data(e); run(async () => { await api('/auth/reenviar', 'POST', { phone, channel: 'RESET' }); setMsg('Si la cuenta existe, te enviamos un código'); }); }}>
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Teléfono (+549...)" required />
        <button>Enviar código</button>
      </form>
      <form onSubmit={(e) => { const f = data(e); run(async () => { await api('/auth/clave', 'POST', { phone, code: f.get('code'), password: f.get('password') }); setMsg('Contraseña cambiada'); }); }}>
        <input name="code" placeholder="Código de 6 dígitos" inputMode="numeric" required />
        <input name="password" type="password" minLength={8} placeholder="Contraseña nueva" required />
        <button>Cambiar contraseña</button>
      </form>
      <p role="status">{msg}</p>
    </>
  );
}

export function CsvImport() {
  const { msg, setMsg, run } = useRun();
  const upload = (file: File) => run(async () => {
    const res = await fetch('/api/productos/importar', {
      method: 'POST',
      headers: { 'Content-Type': 'text/csv', Authorization: `Bearer ${localStorage.getItem('token')}` },
      body: await file.text(),
    });
    const r = await res.json();
    if (!res.ok) throw new Error(r.error);
    setMsg([`Agregados: ${r.added}`, ...r.errors.map((x: { row: number; error: string }) => `Fila ${x.row}: ${x.error}`)].join('\n'));
  });
  return (
    <>
      <h3>Importar CSV (nombre, precio, tipo)</h3>
      <input type="file" accept=".csv" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />
      <p role="status" style={{ whiteSpace: 'pre-line' }}>{msg}</p>
    </>
  );
}

type Promo = { id: string; days: number; amount: number; status: string };

export function Promotions() {
  const [list, setList] = useState<Promo[]>([]);
  const { msg, run } = useRun();
  const load = async () => setList(await api('/mis-destacados'));
  return (
    <>
      <h3>Destacar mi comercio</h3>
      <form onSubmit={(e) => { const f = data(e); run(async () => { await api('/destacados', 'POST', { days: Number(f.get('days')) }); await load(); }); }}>
        <input name="days" type="number" min="1" max="45" placeholder="Días (1 a 45)" required />
        <button>Solicitar</button>
      </form>
      <button onClick={() => run(load)}>Ver mis destacados</button>
      {list.map((p) => <article key={p.id}>{p.days} días · {ars(p.amount)} · <b>{p.status}</b>
        {p.status === 'PENDIENTE' && <button onClick={() => run(async () => { await api(`/destacados/${p.id}`, 'DELETE'); await load(); })}>Cancelar</button>}
      </article>)}
      <p role="status">{msg}</p>
    </>
  );
}

export function Admin() {
  const [promos, setPromos] = useState<Promo[]>([]);
  const [reports, setReports] = useState<{ id: string; reportedId: string; reason: string }[]>([]);
  const { msg, run } = useRun();
  const load = async () => { setPromos(await api('/admin/destacados')); setReports(await api('/admin/reportes')); };
  useEffect(() => { run(load); }, []);
  const decide = (id: string, status: string) => run(async () => { await api(`/admin/destacados/${id}`, 'PATCH', { status }); await load(); });
  return (
    <>
      <h3>Destacados pendientes</h3>
      {promos.map((p) => <article key={p.id}>{p.days} días · {ars(p.amount)}<br />
        <button onClick={() => decide(p.id, 'ACTIVO')}>Aprobar (pago recibido)</button>
        <button onClick={() => decide(p.id, 'RECHAZADO')}>Rechazar</button>
      </article>)}
      <h3>Reportes</h3>
      {reports.map((r) => <article key={r.id}>{r.reason}<br /><small>Usuario {r.reportedId}</small></article>)}
      <p role="status">{msg}</p>
    </>
  );
}
