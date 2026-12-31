import { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';

let io: Server | undefined;

// verify devuelve el usuario y la sesión del token, o null
export function startRealtime(server: HttpServer, verify: (token: string) => Promise<{ userId: string; sessionId: string } | null>) {
  io = new Server(server, { path: '/api/socket.io', maxHttpBufferSize: 1e4 });
  io.use(async (socket, next) => {
    try {
      const found = await verify(String(socket.handshake.auth.token ?? ''));
      if (!found) return next(new Error('Sesión inválida'));
      await socket.join([`u:${found.userId}`, `s:${found.sessionId}`]);
      next();
    } catch { next(new Error('No se pudo conectar')); }
  });
  return io;
}
export const notify = (userId: string, from: string) => io?.to(`u:${userId}`).emit('mensaje', { from });
export const closeSession = (sessionId: string) => io?.in(`s:${sessionId}`).disconnectSockets(true);
export const closeUser = (userId: string) => io?.in(`u:${userId}`).disconnectSockets(true);
