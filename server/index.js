// The Tumbledeck server: static files over HTTP, the game over WebSocket at /ws.
// Rooms live in this process's memory. Run exactly ONE instance: players on different instances could not meet.
import { realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { RoomManager } from '../shared/rooms.js';
import { createStaticHandler, sendText } from './static.js';
import { Visitors, visitorKey } from './visitors.js';

const MAX_MESSAGE_BYTES = 4096;
const MAX_BUFFERED_BYTES = 128 * 1024; // dozens of updates: only a client that stopped reading gets here

// Each connection has a bucket of tokens. Playing fast never empties it; a script does.
const BUCKET_SIZE = 40;
const REFILL_PER_SECOND = 12;
const COSTS = { create: 6, join: 4, hello: 2, emote: 3 };
const MAX_DROPPED = 200; // messages over the limit before we hang up

/**
 * @param {{ distDir?: string, maxRooms?: number, maxConnections?: number, maxPerVisitor?: number, clientIpHeader?: string,
 *   heartbeatMs?: number, helloMs?: number, rooms?: object }} [options]
 *   `rooms` is passed on to RoomManager.
 */
export function createGameServer({
  distDir = fileURLToPath(new URL('../dist', import.meta.url)),
  maxRooms = 400, maxConnections = 1000, maxPerVisitor = 40, clientIpHeader = '', heartbeatMs = 20_000, helloMs = 10_000, rooms = {},
} = {}) {
  const manager = new RoomManager({ maxRooms, onError: logError, ...rooms });
  const visitors = new Visitors({ maxConnections: maxPerVisitor });
  const serveStatic = createStaticHandler(distDir);
  const http = createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      logError(err);
      if (res.headersSent) res.destroy();
      else sendText(res, 500, 'Something went wrong');
    });
  });
  http.requestTimeout = 20_000;

  async function handleRequest(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin'); // invite links carry the room code
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return sendText(res, 405, 'Method not allowed');
    }
    let pathname;
    try {
      pathname = decodeURIComponent(req.url.split(/[?#]/, 1)[0]);
    } catch {
      return sendText(res, 400, 'Bad request');
    }
    if (!pathname.startsWith('/') || pathname.includes('\0')) return sendText(res, 400, 'Bad request');
    if (pathname === '/healthz') {
      const status = { ok: true, rooms: manager.rooms.size, connections: sockets.clients.size };
      return sendText(res, 200, JSON.stringify(status), 'application/json');
    }
    return serveStatic(req, res, pathname);
  }

  // Compression is off: messages are small and it costs memory on every connection.
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES, perMessageDeflate: false });

  http.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    if (req.url.split('?', 1)[0] !== '/ws') return refuse(socket, '404 Not Found');
    if (sockets.clients.size >= maxConnections) return refuse(socket, '503 Service Unavailable');
    const visitor = visitors.enter(visitorKey(req, clientIpHeader));
    if (!visitor) return refuse(socket, '429 Too Many Requests');
    socket.on('close', visitor.leave);
    sockets.handleUpgrade(req, socket, head, (ws) => accept(ws, visitor));
  });

  function accept(ws, visitor) {
    const connection = manager.connect((message) => {
      if (ws.readyState !== ws.OPEN) return;
      if (ws.bufferedAmount > MAX_BUFFERED_BYTES) ws.terminate(); // not reading; it can resume later
      else ws.send(JSON.stringify(message));
    });
    const refuseMessage = (code, message) => ws.send(JSON.stringify({ t: 'error', code, message }));
    const spend = createBucket();
    let dropped = 0;
    // The game says hello as soon as it connects. Anything that stays silent is only taking up a place.
    const silence = setTimeout(() => ws.close(1008, 'No hello'), helloMs);

    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {}); // oversized or malformed frames; 'close' follows
    ws.on('close', () => {
      clearTimeout(silence);
      connection.close();
    });
    ws.on('message', (data, isBinary) => {
      if (ws.readyState !== ws.OPEN) return;
      let message = null;
      if (!isBinary) {
        try { message = JSON.parse(data); } catch { /* refused below as null */ }
      }
      const type = message?.t;
      const cost = typeof type === 'string' && Object.hasOwn(COSTS, type) ? COSTS[type] : 1;
      if (type === 'hello') clearTimeout(silence);
      if (!spend(cost) || !visitor.afford(type)) {
        dropped += 1;
        if (dropped > MAX_DROPPED) ws.close(1008, 'Too many messages');
        else if (dropped % 20 === 1) refuseMessage('rate_limited', "You're going too fast. Wait a moment and try again.");
        return;
      }
      dropped = Math.max(0, dropped - 1);
      connection.receive(message);
    });
  }

  const heartbeat = setInterval(() => {
    visitors.sweep();
    for (const ws of sockets.clients) {
      if (!ws.alive) {
        ws.terminate();
        continue;
      }
      ws.alive = false;
      ws.ping();
    }
  }, heartbeatMs);

  return {
    manager,
    /** Resolves with the port in use. */
    listen: (port, host = '0.0.0.0') => new Promise((resolve, reject) => {
      http.once('error', reject);
      http.listen(port, host, () => {
        http.off('error', reject);
        resolve(http.address().port);
      });
    }),
    /** Says goodbye to every client and resolves once all connections have ended. */
    close: (graceMs = 2000) => new Promise((resolve) => {
      clearInterval(heartbeat);
      for (const ws of sockets.clients) ws.close(1001, 'Server is restarting');
      manager.dispose();
      const force = setTimeout(() => {
        for (const ws of sockets.clients) ws.terminate();
        http.closeAllConnections();
      }, graceMs);
      http.close(() => {
        clearTimeout(force);
        resolve();
      });
    }),
  };
}

function createBucket() {
  let tokens = BUCKET_SIZE;
  let last = performance.now();
  return (cost) => {
    const now = performance.now();
    tokens = Math.min(BUCKET_SIZE, tokens + ((now - last) / 1000) * REFILL_PER_SECOND);
    last = now;
    if (tokens < cost) return false;
    tokens -= cost;
    return true;
  };
}

function refuse(socket, status) {
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`, () => socket.destroy());
}

// Only errors are logged, never messages: a hello carries a session token.
function logError(err) {
  console.error(err);
}

async function main() {
  const port = Number(process.env.PORT || 8080);
  // Set this only to a header your host always sets itself; see visitors.js.
  const server = createGameServer({ clientIpHeader: (process.env.CLIENT_IP_HEADER ?? '').toLowerCase() });
  let stopping = false;
  const stop = async () => {
    if (stopping) process.exit(1); // asked twice
    stopping = true;
    console.log('Shutting down');
    await server.close();
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  try {
    await server.listen(port);
    console.log(`Tumbledeck is running on http://localhost:${port}`);
  } catch (err) {
    console.error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use. Set PORT to another one.` : err);
    process.exit(1);
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
