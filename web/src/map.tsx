import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { api } from './api';

// El servidor público de OSM es solo para pruebas: en producción va un proveedor de mosaicos
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const locate = () => new Promise<{ lat: number; lng: number }>((ok, fail) =>
  navigator.geolocation.getCurrentPosition(
    (p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude }),
    () => fail(new Error('No se pudo obtener tu ubicación')),
    { timeout: 10000 },
  ));

type Near = { name: string; slug: string; address: string; lat: number; lng: number; metros: number };

export function Nearby({ q }: { q: string }) {
  const [state, setState] = useState<{ me: { lat: number; lng: number }; list: Near[] } | null>(null);
  const [msg, setMsg] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { setState(null); setMsg(''); }, [q]);
  useEffect(() => {
    if (!state || !box.current) return;
    const map = new maplibregl.Map({
      container: box.current,
      center: [state.me.lng, state.me.lat],
      zoom: 13,
      style: { version: 8, sources: { osm: { type: 'raster', tiles: [TILES], tileSize: 256, attribution: '© OpenStreetMap' } }, layers: [{ id: 'osm', type: 'raster', source: 'osm' }] },
    });
    new maplibregl.Marker({ color: '#dc2626' }).setLngLat([state.me.lng, state.me.lat]).addTo(map);
    state.list.forEach((s) => new maplibregl.Marker().setLngLat([s.lng, s.lat]).setPopup(new maplibregl.Popup().setText(`${s.name} · ${s.address}`)).addTo(map));
    return () => map.remove();
  }, [state]);
  const search = async () => {
    try {
      const me = await locate();
      const list: Near[] = await api(`/cercanos?q=${encodeURIComponent(q)}&lat=${me.lat}&lng=${me.lng}`);
      setState({ me, list });
      setMsg(list.length ? '' : 'No hay comercios a menos de 5 km');
    } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <>
      <button onClick={search}>Ver cercanos en el mapa</button>
      <p role="status">{msg}</p>
      {state && <div ref={box} style={{ height: 320 }} />}
      {state?.list.map((s) => <p key={s.slug + s.address}>{s.name} · {s.address} · {s.metros} m</p>)}
    </>
  );
}

export function SetLocation() {
  const [msg, setMsg] = useState('');
  const save = async () => {
    try { await api('/mi-comercio/ubicacion', 'PUT', await locate()); setMsg('Ubicación guardada'); }
    catch (e) { setMsg((e as Error).message); }
  };
  return (
    <>
      <h3>Ubicación del local</h3>
      <button onClick={save}>Usar mi ubicación actual</button>
      <p role="status">{msg}</p>
    </>
  );
}
