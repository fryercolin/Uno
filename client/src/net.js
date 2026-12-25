// Two interchangeable connections: a WebSocket to the game server, and an in-page room for practice.
import { RoomManager } from '@shared/rooms.js';

const TOKEN_KEY = 'tumbledeck.token';
// Per tab, so two tabs are two players; survives a refresh, so a refresh resumes the seat.
const readToken = () => {
  try { return sessionStorage.getItem(TOKEN_KEY) ?? undefined; } catch { return undefined; }
};
const saveToken = (token) => {
  try { sessionStorage.setItem(TOKEN_KEY, token); } catch { /* storage can be blocked; resuming just won't work */ }
};

/** Drops this tab's claim on its seat, so the next connection is a new player. */
export function forgetSession() {
  try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* nothing was saved */ }
}

export function connectOnline({ profile, onMessage, onStatus }) {
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  let socket;
  let retry = 0;
  let retryTimer;
  let pingTimer;
  let lastSeen = 0;
  let closed = false;
  let ready = false;
  let outbox = [];

  function open() {
    clearTimeout(retryTimer);
    onStatus('connecting');
    const ws = new WebSocket(url);
    socket = ws;
    ws.onopen = () => {
      lastSeen = Date.now();
      ws.send(JSON.stringify({ t: 'hello', ...profile(), token: readToken() }));
      pingTimer = setInterval(() => {
        // A phone that slept can hold a dead socket open; silence means it is gone.
        if (Date.now() - lastSeen > 25_000) ws.close();
        else ws.send('{"t":"ping"}');
      }, 10_000);
    };
    ws.onmessage = ({ data }) => {
      if (ws !== socket) return;
      lastSeen = Date.now();
      let message;
      try { message = JSON.parse(data); } catch { return; }
      if (message.t === 'pong') return;
      if (message.t === 'welcome') {
        saveToken(message.token);
        retry = 0;
        ready = true;
        onStatus('online');
      }
      onMessage(message);
      if (message.t === 'welcome') {
        const queued = outbox;
        outbox = [];
        queued.forEach(send);
      }
    };
    ws.onclose = () => {
      clearInterval(pingTimer);
      if (ws !== socket || closed) return;
      ready = false;
      outbox = [];
      onStatus('offline');
      retryTimer = setTimeout(open, Math.min(8000, 500 * 2 ** retry++) * (0.7 + Math.random() * 0.6));
    };
  }

  function send(message) {
    if (ready && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    // Moves are never replayed after a drop: the table may have changed. Joining or creating a room is safe to hold.
    else if (message.t === 'create' || message.t === 'join') outbox = [message];
  }

  const wake = () => {
    if (!closed && document.visibilityState === 'visible' && socket.readyState === WebSocket.CLOSED) {
      retry = 0;
      open();
    }
  };
  document.addEventListener('visibilitychange', wake);
  addEventListener('online', wake);

  open();
  return {
    send,
    get ready() { return ready; },
    close() {
      closed = true;
      clearTimeout(retryTimer);
      clearInterval(pingTimer);
      document.removeEventListener('visibilitychange', wake);
      removeEventListener('online', wake);
      socket.close();
    },
  };
}

export function connectPractice({ profile, onMessage, onStatus }) {
  const manager = new RoomManager();
  // Messages arrive on a later tick and as copies, exactly as they would over a socket.
  const connection = manager.connect((message) => {
    const copy = structuredClone(message);
    queueMicrotask(() => onMessage(copy));
  });
  onStatus('online');
  const send = (message) => connection.receive(structuredClone(message));
  send({ t: 'hello', ...profile() });
  return {
    send,
    ready: true,
    close() {
      connection.close();
      manager.dispose();
    },
  };
}
