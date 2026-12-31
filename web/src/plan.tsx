import { useEffect, useState } from 'react';
import { api } from './api';

export function Plan() {
  const [info, setInfo] = useState<{ plan: string; downgradeTo?: string; downgradeAt?: string } | null>(null);
  const [msg, setMsg] = useState('');
  const show = (e: Error) => setMsg(e.message);
  const load = () => api('/mi-plan').then(setInfo).catch(show);
  useEffect(() => { load(); }, []);
  const lower = (plan: string) => {
    if (confirm(`En 24 horas pasás a ${plan}. Se pueden ocultar productos y cancelar turnos elegidos al azar. ¿Seguir?`))
      api('/mi-plan/baja', 'POST', { plan }).then(load).catch(show);
  };
  const download = async () => {
    const res = await fetch('/api/mi-comercio/productos.csv', { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
    if (!res.ok) return setMsg('No se pudo descargar');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = 'productos.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  if (!info) return <p role="status">{msg}</p>;
  return (
    <>
      <h3>Mi plan: {info.plan}</h3>
      <button onClick={download}>Descargar productos (CSV)</button>
      {info.downgradeTo ? <>
        <p>Pasás a {info.downgradeTo} el {new Date(info.downgradeAt!).toLocaleString('es-AR')}</p>
        <button onClick={() => api('/mi-plan/baja', 'DELETE').then(load).catch(show)}>Cancelar la baja</button>
      </> : <>
        {info.plan === 'PREMIUM' && <button onClick={() => lower('STARTER')}>Bajar a Starter</button>}
        {info.plan !== 'GRATIS' && <button onClick={() => lower('GRATIS')}>Bajar a Gratis</button>}
      </>}
      <p role="status">{msg}</p>
    </>
  );
}
