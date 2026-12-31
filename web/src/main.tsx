import { FormEvent, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, ars } from './api';
import { Plan } from './plan';
import { Nearby, SetLocation } from './map';
import { Chat, Coupons, Reviews } from './social';
import { Admin, CsvImport, Promotions, Recover } from './manage';

const values = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
};

function useRun() {
  const [msg, setMsg] = useState('');
  const run = async (fn: () => Promise<unknown>, ok = 'Listo') => {
    try { await fn(); setMsg(ok); } catch (e) { setMsg((e as Error).message); }
  };
  return [msg, run] as const;
}

function Access({ onLogin }: { onLogin: () => void }) {
  const [mode, setMode] = useState<'ingresar' | 'registro' | 'verificar'>('ingresar');
  const [msg, run] = useRun();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    const v = values(e);
    run(async () => {
      if (mode === 'ingresar') {
        localStorage.setItem('token', (await api('/auth/ingresar', 'POST', v)).token);
        onLogin();
      } else if (mode === 'registro') {
        await api('/auth/registro', 'POST', v);
        setMode('verificar');
      } else await api('/auth/verificar', 'POST', v);
    }, mode === 'verificar' ? 'Verificado' : '');
  };
  return (
    <>
      <nav>{(['ingresar', 'registro', 'verificar'] as const).map((m) => <button key={m} onClick={() => setMode(m)}>{m}</button>)}</nav>
      <form onSubmit={submit} key={mode}>
        <input name="phone" placeholder="Teléfono (+549...)" required />
        {mode === 'registro' && <input name="email" type="email" placeholder="Mail" required />}
        {mode !== 'verificar' && <input name="password" type="password" placeholder="Contraseña (mínimo 8)" required />}
        {mode === 'verificar' && <>
          <select name="channel"><option value="SMS">Código del SMS</option><option value="EMAIL">Código del mail</option></select>
          <input name="code" placeholder="Código de 6 dígitos" inputMode="numeric" required />
        </>}
        <button>Continuar</button>
      </form>
      <p role="status">{msg}</p>
      <Recover />
    </>
  );
}

function Search({ chatWith }: { chatWith: (slug: string) => void }) {
  const [list, setList] = useState<any[]>([]);
  const [msg, run] = useRun();
  const [term, setTerm] = useState('');
  const buy = (p: any, e: FormEvent<HTMLFormElement>) => {
    const v = values(e);
    const couponId = v.coupon?.trim() || undefined;
    run(() => p.isService
      ? api('/turnos', 'POST', { productId: p.id, startsAt: new Date(v.date).toISOString(), couponId })
      : api('/pedidos', 'POST', { items: [{ productId: p.id, qty: Number(v.qty) }], couponId }),
      p.isService ? 'Turno reservado' : 'Pedido enviado');
  };
  return (
    <>
      <form onSubmit={(e) => { const { q } = values(e); setTerm(q); run(async () => setList(await api(`/buscar?q=${encodeURIComponent(q)}`)), ''); }}>
        <input name="q" placeholder="¿Qué buscás?" minLength={2} required />
        <button>Buscar</button>
      </form>
      <p role="status">{msg}</p>
      {term && <Nearby q={term} />}
      {list.map((p) => (
        <article key={p.id}>
          <b>{p.name}</b> · {ars(p.price)} {p.destacado && '⭐'}<br />{p.business.name}
          <form onSubmit={(e) => buy(p, e)}>
            {p.isService ? <input name="date" type="datetime-local" required /> : <input name="qty" type="number" min="1" max="100" defaultValue="1" />}
            <input name="coupon" placeholder="Código de cupón (opcional)" />
            <button>{p.isService ? 'Reservar' : 'Pedir'}</button>
          </form>
          <button onClick={() => chatWith(p.business.slug)}>Escribir al comercio</button>
          <Reviews slug={p.business.slug} />
        </article>
      ))}
    </>
  );
}

function History({ shop }: { shop: boolean }) {
  const [orders, setOrders] = useState<any[]>([]);
  const [turns, setTurns] = useState<any[]>([]);
  const [msg, run] = useRun();
  const q = shop ? '?como=comercio' : '';
  const load = async () => { setOrders(await api('/pedidos' + q)); setTurns(await api('/turnos' + q)); };
  useEffect(() => { run(load, ''); }, [shop]);
  const change = (path: string, status: string) => run(async () => { await api(path, 'PATCH', { status }); await load(); });
  const next: Record<string, string[]> = shop
    ? { PENDIENTE: ['EN_PROCESO', 'CANCELADO'], EN_PROCESO: ['ENTREGADO', 'CANCELADO'], AGENDADO: ['TERMINADO', 'NO_ASISTIO', 'CANCELADO'] }
    : { PENDIENTE: ['CANCELADO'], AGENDADO: ['CANCELADO'] };
  const card = (path: string, id: string, title: string, status: string) => (
    <article key={id}>{title}<br /><b>{status}</b><br />
      {next[status]?.map((s) => <button key={s} onClick={() => change(`${path}/${id}`, s)}>{s}</button>)}
    </article>
  );
  return (
    <>
      <p role="status">{msg}</p>
      <h3>Pedidos</h3>
      {orders.map((o) => card('/pedidos', o.id, `${o.items.map((i: any) => `${i.qty} × ${i.name}`).join(', ')} · ${ars(o.total)}`, o.status))}
      <h3>Turnos</h3>
      {turns.map((t) => card('/turnos', t.id, `${new Date(t.startsAt).toLocaleString('es-AR')} · ${ars(t.price)}`, t.status))}
    </>
  );
}

function Shop() {
  const [msg, run] = useRun();
  return (
    <>
      <h3>Crear mi comercio</h3>
      <form onSubmit={(e) => { const v = values(e); run(() => api('/auth/comercio', 'POST', v)); }}>
        {[['name', 'Nombre'], ['category', 'Rubro'], ['slug', 'Enlace (ej. mi-local)'], ['address', 'Dirección'], ['city', 'Ciudad']].map(([n, l]) => <input key={n} name={n} placeholder={l} required />)}
        <button>Crear</button>
      </form>
      <h3>Agregar producto o servicio</h3>
      <form onSubmit={(e) => { const v = values(e); run(() => api('/productos', 'POST', { name: v.name, price: Number(v.price), isService: v.type === 'servicio' })); }}>
        <input name="name" placeholder="Nombre" required />
        <input name="price" type="number" min="0.01" step="0.01" placeholder="Precio" required />
        <select name="type"><option value="producto">Producto</option><option value="servicio">Servicio</option></select>
        <button>Agregar</button>
      </form>
      <p role="status">{msg}</p>
      <CsvImport />
      <Coupons />
      <Promotions />
      <Plan />
      <SetLocation />
      <History shop />
    </>
  );
}

function App() {
  const [logged, setLogged] = useState(!!localStorage.getItem('token'));
  const [tab, setTab] = useState('Buscar');
  const [slug, setSlug] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => { if (logged) api('/auth/yo').then((u) => setIsAdmin(u.isAdmin)).catch(() => {}); }, [logged]);
  if (!logged) return <><h1>Tousapp</h1><Access onLogin={() => setLogged(true)} /></>;
  const out = async () => {
    await api('/auth/salir', 'POST').catch(() => {});
    localStorage.removeItem('token');
    setLogged(false);
  };
  return (
    <>
      <h1>Tousapp</h1>
      <nav>{['Buscar', 'Chat', 'Mis compras', 'Mi comercio', ...(isAdmin ? ['Admin'] : [])].map((t) => <button key={t} onClick={() => setTab(t)} aria-pressed={tab === t}>{t}</button>)}<button onClick={out}>Salir</button></nav>
      {tab === 'Buscar' ? <Search chatWith={(s) => { setSlug(s); setTab('Chat'); }} /> : tab === 'Chat' ? <Chat slug={slug} /> : tab === 'Admin' && isAdmin ? <Admin /> : tab === 'Mis compras' ? <History shop={false} /> : <Shop />}
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
