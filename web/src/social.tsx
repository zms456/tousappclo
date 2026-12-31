import { FormEvent, useEffect, useState } from 'react';
import { api } from './api';
import { io } from 'socket.io-client';

export function Chat({ slug }: { slug: string }) {
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [to, setTo] = useState('');
  const [messages, setMessages] = useState<{ id: string; from: string; text: string; photo?: boolean }[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const show = (e: Error) => setError(e.message);
  const loadPeople = () => api('/conversaciones').then(setPeople).catch(show);
  useEffect(() => { loadPeople(); }, []);
  useEffect(() => {
    setMessages([]);
    let active = true;
    const load = () => { if (to) api(`/mensajes/${to}`).then((m) => { if (active) setMessages(m); }).catch(show); };
    load();
    const socket = io({ path: '/api/socket.io', auth: { token: localStorage.getItem('token') } });
    socket.on('connect', load); // al reconectar trae lo que llegó mientras tanto
    socket.on('mensaje', ({ from }: { from: string }) => { if (from === to) load(); else loadPeople(); });
    return () => { active = false; socket.close(); };
  }, [to]);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const r = await api('/mensajes', 'POST', to ? { to, text } : { slug, text });
      setText(''); setError(''); setTo(r.to); loadPeople();
      setMessages(await api(`/mensajes/${r.to}`));
    } catch (err) { show(err as Error); }
  };
  const sendPhoto = async (file: File) => {
    const res = await fetch(`/api/mensajes/${to}/foto`, { method: 'POST', headers: { 'Content-Type': file.type, Authorization: `Bearer ${localStorage.getItem('token')}` }, body: file });
    if (!res.ok) return setError((await res.json().catch(() => ({}))).error ?? 'No se pudo enviar la foto');
    setError('');
    setMessages(await api(`/mensajes/${to}`));
  };
  return (
    <>
      <select value={to} onChange={(e) => setTo(e.target.value)}>
        <option value="">{slug ? `Nuevo mensaje a ${slug}` : 'Elegí una conversación'}</option>
        {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {messages.map((m) => <article key={m.id}><b>{m.from === to ? 'Recibido' : 'Vos'}:</b> {m.photo ? <Photo id={m.id} /> : m.text}</article>)}
      {(to || slug) && <form onSubmit={send}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Mensaje" maxLength={2000} required />
        <button>Enviar</button>
      </form>}
      {to && <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) sendPhoto(f); e.target.value = ''; }} />}
      <p role="status">{error}</p>
    </>
  );
}

function Photo({ id }: { id: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let created = '';
    let active = true;
    fetch(`/api/fotos/${id}`, { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } })
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then((b) => { if (active) setUrl((created = URL.createObjectURL(b))); })
      .catch(() => {});
    return () => { active = false; URL.revokeObjectURL(created); };
  }, [id]);
  return url ? <img src={url} alt="Foto enviada" style={{ maxWidth: '100%' }} /> : <span>Foto</span>;
}

export function Reviews({ slug }: { slug: string }) {
  const [list, setList] = useState<{ rating: number; comment: string }[] | null>(null);
  const [msg, setMsg] = useState('');
  const load = () => api(`/comercios/${slug}/resenas`).then(setList).catch((e) => setMsg(e.message));
  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api(`/comercios/${slug}/resenas`, 'POST', { rating: Number(f.get('rating')), comment: f.get('comment') });
      setMsg('Gracias por tu opinión'); load();
    } catch (err) { setMsg((err as Error).message); }
  };
  if (!list) return <button onClick={load}>Ver opiniones</button>;
  return (
    <>
      {list.length === 0 && <p>Todavía no hay opiniones.</p>}
      {list.map((r, i) => <p key={i}>{'★'.repeat(r.rating)} {r.comment}</p>)}
      <form onSubmit={send}>
        <select name="rating" defaultValue="5">{[5, 4, 3, 2, 1].map((n) => <option key={n}>{n}</option>)}</select>
        <input name="comment" placeholder="Tu comentario" maxLength={500} />
        <button>Opinar</button>
      </form>
      <p role="status">{msg}</p>
    </>
  );
}

export function Coupons() {
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const [msg, setMsg] = useState('');
  const load = () => api('/mi-comercio').then((s) => setProducts(s.products)).catch((e) => setMsg(e.message));
  const create = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      const r = await api('/cupones', 'POST', {
        percent: Number(f.get('percent')),
        expiresAt: new Date(`${f.get('date')}T23:59:00-03:00`).toISOString(),
        productIds: f.getAll('product'),
      });
      setMsg(`Código del cupón: ${r.id}`);
    } catch (err) { setMsg((err as Error).message); }
  };
  return (
    <>
      <h3>Cupones</h3>
      <button onClick={load}>Elegir productos</button>
      {products.length > 0 && <form onSubmit={create}>
        {products.map((p) => <label key={p.id} style={{ display: 'block' }}><input type="checkbox" name="product" value={p.id} style={{ width: 'auto' }} /> {p.name}</label>)}
        <input name="percent" type="number" min="1" max="100" placeholder="Descuento %" required />
        <input name="date" type="date" required />
        <button>Crear cupón</button>
      </form>}
      <p role="status">{msg}</p>
    </>
  );
}
