import { useEffect, useState } from 'react';
import { Button, ScrollView, Text, View } from 'react-native';

type Api = (path: string, method?: string, body?: unknown) => Promise<any>;
const card = { borderWidth: 1, borderColor: '#ddd', borderRadius: 8, padding: 12, marginVertical: 4 };

export function History({ api }: { api: Api }) {
  const [orders, setOrders] = useState<any[]>([]);
  const [turns, setTurns] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  const load = () => Promise.all([api('/pedidos'), api('/turnos')])
    .then(([o, t]) => { setOrders(o); setTurns(t); })
    .catch((e) => setMsg(e.message));
  useEffect(() => { load(); }, []);
  const cancel = (path: string) => api(path, 'PATCH', { status: 'CANCELADO' })
    .then(() => { setMsg('Cancelado'); return load(); })
    .catch((e) => setMsg(e.message));
  return (
    <ScrollView>
      <Button title="Actualizar" onPress={load} />
      <Text>{msg}</Text>
      <Text style={{ fontWeight: 'bold' }}>Pedidos</Text>
      {orders.map((o) => (
        <View key={o.id} style={card}>
          <Text>{o.items.map((i: any) => `${i.qty} × ${i.name}`).join(', ')} · ${o.total} · {o.status}</Text>
          {o.status === 'PENDIENTE' && <Button title="Cancelar pedido" onPress={() => cancel(`/pedidos/${o.id}`)} />}
        </View>
      ))}
      <Text style={{ fontWeight: 'bold' }}>Turnos</Text>
      {turns.map((t) => (
        <View key={t.id} style={card}>
          <Text>{new Date(t.startsAt).toLocaleString('es-AR')} · ${t.price} · {t.status}</Text>
          {t.status === 'AGENDADO' && <Button title="Cancelar turno" onPress={() => cancel(`/turnos/${t.id}`)} />}
        </View>
      ))}
    </ScrollView>
  );
}
