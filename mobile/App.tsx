import { useEffect, useState } from 'react';
import { Button, FlatList, StatusBar, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { io } from 'socket.io-client';
import { History } from './history';

const BASE = process.env.EXPO_PUBLIC_API ?? '';

const useSession = create<{ token: string | null; set: (t: string | null) => void }>((set) => ({
  token: null,
  set: (token) => {
    if (token) SecureStore.setItemAsync('token', token);
    else SecureStore.deleteItemAsync('token');
    set({ token });
  },
}));

async function api(path: string, method = 'GET', body?: unknown) {
  const { token, set } = useSession.getState();
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) set(null);
  if (!res.ok) throw new Error(data.error ?? 'No se pudo completar');
  return data;
}

const input = { borderWidth: 1, borderColor: '#999', borderRadius: 8, padding: 12, marginVertical: 4 };
const card = { borderWidth: 1, borderColor: '#ddd', borderRadius: 8, padding: 12, marginVertical: 4 };

function Login() {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const set = useSession((s) => s.set);
  const enter = () => api('/auth/ingresar', 'POST', { phone, password }).then((r) => set(r.token)).catch((e) => setError(e.message));
  return (
    <View>
      <TextInput style={input} placeholder="Teléfono (+549...)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
      <TextInput style={input} placeholder="Contraseña" value={password} onChangeText={setPassword} secureTextEntry />
      <Button title="Ingresar" onPress={enter} />
      <Text>{error}</Text>
    </View>
  );
}

function Search({ write }: { write: (slug: string) => void }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  const show = (e: Error) => setMsg(e.message);
  const [when, setWhen] = useState('');
  const reserve = (productId: string) => {
    const date = new Date(when.trim().replace(' ', 'T') + ':00-03:00');
    if (isNaN(date.getTime())) return setMsg('Escribí la fecha así: 2027-01-15 14:30');
    api('/turnos', 'POST', { productId, startsAt: date.toISOString() }).then(() => setMsg('Turno reservado')).catch(show);
  };
  const search = () => api(`/buscar?q=${encodeURIComponent(q)}`).then((r) => { setList(r); setMsg(r.length ? '' : 'Sin resultados'); }).catch(show);
  const order = (productId: string) => api('/pedidos', 'POST', { items: [{ productId, qty: 1 }] }).then(() => setMsg('Pedido enviado')).catch(show);
  return (
    <View style={{ flex: 1 }}>
      <TextInput style={input} placeholder="¿Qué buscás?" value={q} onChangeText={setQ} onSubmitEditing={search} />
      <Button title="Buscar" onPress={search} />
      <Text>{msg}</Text>
      <FlatList data={list} keyExtractor={(p) => p.id} renderItem={({ item: p }) => (
        <View style={card}>
          <Text>{p.name} · ${p.price} · {p.business.name}</Text>
          {p.isService && <>
            <TextInput style={input} placeholder="AAAA-MM-DD HH:MM" onChangeText={setWhen} />
            <Button title="Reservar turno" onPress={() => reserve(p.id)} />
          </>}
          {!p.isService && <Button title="Pedir 1" onPress={() => order(p.id)} />}
          <Button title="Escribir al comercio" onPress={() => write(p.business.slug)} />
        </View>
      )} />
    </View>
  );
}

function Chat({ slug }: { slug: string }) {
  const token = useSession((s) => s.token);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [to, setTo] = useState('');
  const [messages, setMessages] = useState<{ id: string; from: string; text: string }[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const show = (e: Error) => setError(e.message);
  useEffect(() => {
    let active = true;
    setMessages([]);
    const load = () => {
      api('/conversaciones').then((p) => active && setPeople(p)).catch(show);
      if (to) api(`/mensajes/${to}`).then((m) => active && setMessages(m)).catch(show);
    };
    load();
    const socket = io(BASE, { path: '/api/socket.io', auth: { token }, transports: ['websocket'] });
    socket.on('connect', load);
    socket.on('mensaje', load);
    return () => { active = false; socket.close(); };
  }, [to, token]);
  const send = async () => {
    if (!text.trim()) return;
    try {
      const r = await api('/mensajes', 'POST', to ? { to, text } : { slug, text });
      setText('');
      setError('');
      if (to) setMessages(await api(`/mensajes/${to}`));
      else setTo(r.to);
    } catch (e) { show(e as Error); }
  };
  if (!to && !slug) return (
    <FlatList data={people} keyExtractor={(p) => p.id} ListEmptyComponent={<Text>{error || 'Sin conversaciones'}</Text>}
      renderItem={({ item }) => <View style={card}><Button title={item.name} onPress={() => setTo(item.id)} /></View>} />
  );
  return (
    <View style={{ flex: 1 }}>
      <Text>{people.find((p) => p.id === to)?.name ?? slug}</Text>
      <FlatList data={messages} keyExtractor={(m) => m.id} renderItem={({ item }) => <Text style={card}>{item.from === to ? '' : 'Vos: '}{item.text}</Text>} />
      <Text>{error}</Text>
      <TextInput style={input} placeholder="Mensaje" value={text} onChangeText={setText} />
      <Button title="Enviar" onPress={send} />
    </View>
  );
}

export default function App() {
  const { token, set } = useSession();
  const [tab, setTab] = useState<'buscar' | 'compras' | 'chat'>('buscar');
  const [slug, setSlug] = useState('');
  useEffect(() => { SecureStore.getItemAsync('token').then((t) => t && set(t)); }, []);
  const logout = () => api('/auth/salir', 'POST').catch(() => {}).finally(() => set(null));
  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, padding: 16, backgroundColor: '#fff' }}>
        <StatusBar barStyle="dark-content" />
        {!token ? <Login /> : <>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
            <Button title="Buscar" onPress={() => setTab('buscar')} />
            <Button title="Mis compras" onPress={() => setTab('compras')} />
            <Button title="Chat" onPress={() => { setSlug(''); setTab('chat'); }} />
            <Button title="Salir" onPress={logout} />
          </View>
          {tab === 'compras' ? <History api={api} /> : tab === 'buscar' ? <Search write={(s) => { setSlug(s); setTab('chat'); }} /> : <Chat key={slug} slug={slug} />}
        </>}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}