import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { chooseBotAction } from '../shared/bots.js';
import { getView } from '../shared/engine.js';
import { createGameServer } from '../server/index.js';
import { visitorKey } from '../server/visitors.js';

const FAST = { botDelay: [1, 4], reconnectMs: 2000, takeoverMs: 50 };
const servers = [];

async function serve(options = {}) {
  const server = createGameServer({ distDir: '/nonexistent', ...options, rooms: { ...FAST, ...options.rooms } });
  servers.push(server);
  const port = await server.listen(0, '127.0.0.1');
  return { server, port, url: `ws://127.0.0.1:${port}/ws` };
}

after(() => Promise.all(servers.map((s) => s.close(100))));

/** A player over a real socket. */
class Player {
  constructor(url, name, token) {
    this.name = name;
    this.inbox = [];
    this.raw = [];
    this.waiting = [];
    this.ws = new WebSocket(url);
    this.closed = once(this.ws, 'close').then(([code]) => code);
    this.ws.on('error', () => {});
    this.ws.on('message', (data) => {
      const text = String(data);
      const message = JSON.parse(text);
      this.raw.push(text);
      this.inbox.push(message);
      if (message.t === 'welcome') Object.assign(this, { id: message.playerId, token: message.token });
      if (message.t === 'room') this.room = message.room;
      if (message.t === 'game') this.view = message.view;
      this.onMessage?.(message, text);
      this.waiting = this.waiting.filter((check) => !check());
    });
    this.ready = once(this.ws, 'open').then(() => {
      this.send({ t: 'hello', name, avatar: 'cat', token });
      return this.until(() => this.id);
    }).then(() => this);
  }

  send(message) { this.ws.send(typeof message === 'string' || Buffer.isBuffer(message) ? message : JSON.stringify(message)); }
  last(t) { return this.inbox.findLast((m) => m.t === t); }

  until(condition, ms = 5000) {
    if (condition()) return Promise.resolve(this);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.name} waited too long for ${condition}`)), ms);
      this.waiting.push(() => {
        if (!condition()) return false;
        clearTimeout(timer);
        resolve(this);
        return true;
      });
    });
  }

  /** The next error code, after sending something that should cause one. */
  async error(message) {
    this.inbox = this.inbox.filter((m) => m.t !== 'error');
    this.send(message);
    await this.until(() => this.last('error'));
    return this.last('error').code;
  }

  /** Plays every turn as soon as it comes, slowly enough to stay under the rate limit. */
  autoplay() {
    const move = async () => {
      const { view } = this;
      if (view?.phase === 'over' || view?.currentId !== this.id) return;
      await sleep(85);
      if (this.view === view) this.send({ t: 'action', action: chooseBotAction(view, 'sharp') });
    };
    this.onMessage = (message) => { if (message.t === 'game') move(); };
    move();
  }
}

async function table(url, ...names) {
  const [host, ...guests] = await Promise.all(names.map((name) => new Player(url, name).ready));
  host.send({ t: 'create' });
  await host.until(() => host.room);
  for (const guest of guests) {
    guest.send({ t: 'join', code: host.room.code });
    await guest.until(() => guest.room);
  }
  await host.until(() => host.room.seats.length === names.length);
  return [host, ...guests];
}

/** fetch() tidies paths up; this sends them exactly as written. */
function get(port, path, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: String(Buffer.concat(chunks)) }));
    }).on('error', reject).end();
  });
}

describe('http', () => {
  let port;
  let parent;

  before(async () => {
    parent = await mkdtemp(join(tmpdir(), 'tumbledeck-test-'));
    await mkdir(join(parent, 'dist/assets'), { recursive: true });
    await mkdir(join(parent, 'dist-private'));
    await writeFile(join(parent, 'secret.txt'), 'SECRET');
    await writeFile(join(parent, 'dist-private/secret.txt'), 'SECRET');
    await writeFile(join(parent, 'dist/index.html'), '<!doctype html><title>game</title>');
    await writeFile(join(parent, 'dist/icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    await writeFile(join(parent, 'dist/assets/index-Ab3_xY9z.js'), `console.log(1);${' '.repeat(5000)}`);
    await writeFile(join(parent, 'dist/assets/figtree-latin-D_ZTVBrT.woff2'), 'font');
    ({ port } = await serve({ distDir: join(parent, 'dist') }));
  });
  after(() => rm(parent, { recursive: true }));

  it('serves files with the right type and caching', async () => {
    const cases = [
      ['/', 'text/html; charset=utf-8', 'no-cache'],
      ['/index.html', 'text/html; charset=utf-8', 'no-cache'],
      ['/?room=BCDF', 'text/html; charset=utf-8', 'no-cache'],
      ['/some/page', 'text/html; charset=utf-8', 'no-cache'],
      ['/icon.svg', 'image/svg+xml', 'public, max-age=3600'],
      ['/assets/index-Ab3_xY9z.js', 'text/javascript; charset=utf-8', 'public, max-age=31536000, immutable'],
      ['/assets/figtree-latin-D_ZTVBrT.woff2', 'font/woff2', 'public, max-age=31536000, immutable'],
    ];
    for (const [path, type, cache] of cases) {
      const res = await get(port, path);
      assert.deepEqual([res.status, res.headers['content-type'], res.headers['cache-control']], [200, type, cache], path);
      assert.equal(res.headers['x-content-type-options'], 'nosniff');
    }
    assert.equal((await get(port, '/assets/gone-Ab3_xY9z.js')).status, 404);
    assert.equal((await get(port, '/favicon.ico')).status, 404);
  });

  it('compresses, revalidates and answers HEAD', async () => {
    const path = '/assets/index-Ab3_xY9z.js';
    const zipped = await get(port, path, { headers: { 'Accept-Encoding': 'gzip, br' } });
    assert.equal(zipped.headers['content-encoding'], 'gzip');
    assert.ok(Number(zipped.headers['content-length']) < 500);
    assert.match(await (await fetch(`http://127.0.0.1:${port}${path}`)).text(), /^console\.log\(1\)/);
    assert.equal((await get(port, '/', { headers: { 'If-None-Match': (await get(port, '/')).headers.etag } })).status, 304);
    const head = await get(port, '/', { method: 'HEAD' });
    assert.deepEqual([head.status, head.body], [200, '']);
    assert.equal((await get(port, '/', { method: 'POST' })).status, 405);
  });

  it('never leaves the dist folder', async () => {
    const paths = [
      '/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/assets/../../secret.txt', '/%2e%2e%2fdist-private/secret.txt',
      '/../dist-private/secret.txt', '//etc/passwd', '/....//secret.txt', '/..%5csecret.txt', '/assets/%00.js', '/%', '/%2e%2e/%2e%2e/%2e%2e/%2e%2e/etc/passwd',
    ];
    for (const path of paths) {
      const { status, body } = await get(port, path);
      assert.ok(!/SECRET|root:/.test(body), path);
      assert.ok([200, 400, 404].includes(status), `${path}: ${status}`);
      if (status === 200) assert.match(body, /<title>game/);
    }
  });

  it('reports health, and explains a missing build', async () => {
    const health = await get(port, '/healthz');
    assert.equal(health.status, 200);
    assert.deepEqual(JSON.parse(health.body), { ok: true, rooms: 0, connections: 0 });
    const bare = await serve();
    const page = await get(bare.port, '/');
    assert.equal(page.status, 503);
    assert.match(page.body, /npm run build/);
    assert.equal((await get(bare.port, '/healthz')).status, 200);
  });
});

describe('game over sockets', () => {
  it('plays a full game to a win without leaking a card or a token', async () => {
    const { server, url } = await serve();
    const people = await table(url, 'Ada', 'Bo', 'Cy');
    const [host] = people;
    const room = server.manager.rooms.get(host.room.code);
    let checked = 0;
    const leaks = []; // collected, because the manager swallows what a send() throws
    // Hands change over time, so compare what was sent with who holds what at the moment of sending.
    for (const person of people) {
      const serverSocket = room.seats.find((s) => s.id === person.id).session.conn;
      const { send } = serverSocket;
      serverSocket.send = (message) => {
        const mentioned = new Set(JSON.stringify(message).match(/\bc\d{1,3}\b/g));
        for (const other of people) {
          if (other === person || !room.game) continue;
          for (const { id } of getView(room.game, other.id).hand) if (mentioned.has(id)) leaks.push(`${person.name} saw ${id}`);
        }
        checked += 1;
        send(message);
      };
    }
    host.send({ t: 'settings', rules: { stacking: true, jumpIn: true, sevenZero: false }, turnSeconds: 0 });
    host.send({ t: 'addBot', level: 'normal' });
    host.send({ t: 'start' });
    await Promise.all(people.map((p) => p.until(() => p.view)));
    people.forEach((p) => p.autoplay());
    await Promise.all(people.map((p) => p.until(() => p.room.status === 'over', 90_000)));

    for (const person of people) {
      assert.equal(person.last('game').events.at(-1).type, 'win');
      assert.equal(person.view.winnerId, host.view.winnerId);
      for (const other of people) {
        const seen = person.raw.filter((text) => text.includes(other.token));
        assert.equal(seen.length, other === person ? 1 : 0);
      }
    }
    assert.deepEqual(leaks, []);
    assert.ok(checked > 50);
    assert.equal(host.room.seats.find((s) => s.id === host.view.winnerId).wins, 1);
    people.forEach((p) => p.ws.close());
  });

  it('gives a seat back after a dropped connection, and to the newest of two connections', async () => {
    const { server, url } = await serve();
    const [host, guest] = await table(url, 'Ada', 'Bo');
    host.send({ t: 'start' });
    await guest.until(() => guest.view);
    const { game } = server.manager.rooms.get(host.room.code);
    const isConnected = () => host.room.seats[1].connected;

    guest.ws.terminate();
    await host.until(() => !isConnected());
    const back = await new Player(url, 'Bo', guest.token).ready;
    await back.until(() => back.view);
    assert.equal(back.last('welcome').resumed, true);
    assert.equal(back.id, guest.id);
    assert.deepEqual(back.view, getView(game, guest.id));
    await host.until(isConnected);

    const newest = await new Player(url, 'Bo', guest.token).ready;
    await back.until(() => back.last('left'));
    assert.equal(back.last('left').reason, 'closed');
    back.ws.close();
    await back.closed;
    newest.send({ t: 'emote', id: 'clap' });
    await host.until(() => host.last('emote'));
    assert.equal(isConnected(), true);
  });

  it('moves on by itself when a turn runs out', async () => {
    const { server, url } = await serve();
    const [host, guest] = await table(url, 'Ada', 'Bo');
    server.manager.rooms.get(host.room.code).turnSeconds = 0.15; // the shortest real choice is too slow for a test
    host.send({ t: 'start' });
    await guest.until(() => guest.view);
    const first = host.view.currentId;
    assert.ok(host.last('game').turnEndsAt > host.last('game').serverNow);
    await host.until(() => host.view.currentId !== first);
    await host.until(() => host.view.currentId === first);
    assert.equal(host.view.players.reduce((sum, p) => sum + p.count, 0), 16);
  });

  it('checks permissions and turns', async () => {
    const { url } = await serve();
    const [host, guest] = await table(url, 'Ada', 'Bo');
    assert.equal(await guest.error({ t: 'start' }), 'not_host');
    assert.equal(await guest.error({ t: 'join', code: 'QQQQ' }), 'no_room');
    host.send({ t: 'start' });
    await guest.until(() => guest.view);
    const waiting = [host, guest].find((p) => p.id !== host.view.currentId);
    assert.equal(await waiting.error({ t: 'action', action: { type: 'draw' } }), 'not_your_turn');
    const late = await new Player(url, 'Cy').ready;
    assert.equal(await late.error({ t: 'join', code: host.room.code }), 'in_progress');
  });
});

describe('protection', () => {
  it('answers malformed messages with an error and stays up', async () => {
    const { url, port } = await serve();
    const player = await new Player(url, 'Eve').ready;
    for (const junk of ['', '{', 'null', '[]', '"hello"', '{"t":"__proto__"}', '{"__proto__":{"t":"create"}}', Buffer.from([0, 255, 1])]) {
      assert.equal(await player.error(junk), 'bad_message');
    }
    player.ws.send(Buffer.from('{"t":"create"}'), { binary: true });
    player.send({ t: 'ping' });
    await player.until(() => player.last('pong'));
    assert.equal(player.room, undefined);
    assert.equal((await get(port, '/healthz')).status, 200);
  });

  it('hangs up on oversized messages', async () => {
    const { url } = await serve();
    const player = await new Player(url, 'Eve').ready;
    player.send({ t: 'hello', name: 'x'.repeat(5000) });
    assert.equal(await player.closed, 1009);
  });

  it('slows a flood down, then hangs up, without disturbing the table', async () => {
    const { url } = await serve();
    const [host, guest] = await table(url, 'Ada', 'Eve');
    for (let i = 0; i < 100; i++) guest.send({ t: 'emote', id: 'wave' });
    await guest.until(() => guest.last('error'));
    assert.equal(guest.last('error').code, 'rate_limited');
    guest.send({ t: 'ping' });
    await sleep(300);
    assert.ok(host.inbox.filter((m) => m.t === 'emote').length < 20);
    for (let i = 0; i < 400; i++) guest.send({ t: 'ping' });
    assert.equal(await guest.closed, 1008);
    await host.until(() => !host.room.seats[1].connected);
  });

  it('caps connections and rooms, and only upgrades /ws', async () => {
    const { url, port } = await serve({ maxConnections: 2, maxRooms: 1 });
    const [, guest] = await Promise.all([table(url, 'Ada'), new Player(url, 'Bo').ready]);
    assert.equal(await guest.error({ t: 'create' }), 'room_full');
    const refused = async (address) => {
      const ws = new WebSocket(address);
      const [err] = await once(ws, 'error');
      return err.message;
    };
    assert.match(await refused(url), /503/);
    assert.match(await refused(`ws://127.0.0.1:${port}/other`), /404/);
    guest.ws.close();
    await guest.closed;
    await sleep(30);
    assert.ok((await new Player(url, 'Cy').ready).id);
  });

  it('limits what one visitor can take, but not a private network or an unnamed proxy', async () => {
    const { server, url } = await serve({ maxPerVisitor: 3, clientIpHeader: 'x-real' });
    const from = (address) => new WebSocket(url, address ? { headers: { 'x-real': address } } : {});
    const opened = (ws) => new Promise((resolve) => ws.on('open', () => resolve('open')).on('error', (e) => resolve(e.message)));
    const mine = [from('203.0.113.7'), from('203.0.113.7'), from('203.0.113.7')];
    assert.deepEqual(await Promise.all(mine.map(opened)), ['open', 'open', 'open']);
    assert.match(await opened(from('203.0.113.7')), /429/);
    assert.equal(await opened(from('203.0.113.8')), 'open');
    for (let i = 0; i < 5; i++) assert.equal(await opened(from('')), 'open', 'an unknown address is not counted');
    mine[0].close();
    await once(mine[0], 'close');
    await sleep(30);
    assert.equal(await opened(from('203.0.113.7')), 'open', 'leaving frees a place');

    // Making a table and hanging up, over and over.
    let made = 0;
    for (let i = 0; i < 30; i++) {
      const ws = from('198.51.100.4');
      await once(ws, 'open');
      const reply = new Promise((resolve) => ws.on('message', (data) => {
        const { t, code } = JSON.parse(data);
        if (t === 'room' || t === 'error') resolve(code ?? t);
      }));
      ws.send('{"t":"hello","name":"Mallory"}');
      ws.send('{"t":"create"}');
      if (await reply === 'room') made += 1;
      ws.close();
      await once(ws, 'close');
    }
    assert.ok(made <= 11, `one visitor made ${made} tables`);
    assert.ok(server.manager.rooms.size <= 11);
  });

  it('hangs up on connections that never say hello', async () => {
    const { url } = await serve({ helloMs: 60 });
    const silent = new WebSocket(url);
    const polite = new WebSocket(url);
    polite.on('open', () => polite.send('{"t":"hello"}'));
    const [code] = await once(silent, 'close');
    assert.equal(code, 1008);
    assert.equal(polite.readyState, WebSocket.OPEN);
  });

  it('tells visitors apart by address', () => {
    const key = (remoteAddress, headers = {}, header = '') => visitorKey({ socket: { remoteAddress }, headers }, header);
    assert.equal(key('203.0.113.7'), '203.0.113.7');
    assert.equal(key('::ffff:203.0.113.7'), '203.0.113.7');
    assert.equal(key('2001:db8:1:2::9'), key('2001:db8:1:2:aaaa:bbbb:cccc:dddd'));
    assert.notEqual(key('2001:db8:1:2::9'), key('2001:db8:1:3::9'));
    for (const local of ['127.0.0.1', '::ffff:172.17.0.1', '192.168.1.5', '::1', 'fe80::1%eth0', undefined]) assert.equal(key(local), null);
    assert.equal(key('10.0.0.1', { 'x-real': '203.0.113.9, 10.0.0.2' }, 'x-real'), '203.0.113.9');
    assert.equal(key('10.0.0.1', { 'x-real': 'nonsense' }, 'x-real'), null);
  });

  it('drops connections that stop answering pings', async () => {
    const { url } = await serve({ heartbeatMs: 60 });
    const [host, guest] = await table(url, 'Ada', 'Bo');
    guest.ws._socket.pause(); // a dead network: nothing is read, so no pong is sent
    await host.until(() => host.room.seats[1].connected === false);
    await sleep(200);
    assert.equal(host.ws.readyState, WebSocket.OPEN);
    guest.ws.terminate();
  });
});

describe('process', () => {
  it('starts on PORT, says goodbye on SIGTERM and never logs a token', async () => {
    const probe = await serve();
    await probe.server.close(100);
    const child = spawn(process.execPath, [fileURLToPath(new URL('../server/index.js', import.meta.url))], {
      env: { ...process.env, PORT: String(probe.port) },
    });
    const exited = once(child, 'exit');
    try {
      let output = '';
      child.stdout.on('data', (d) => { output += d; });
      child.stderr.on('data', (d) => { output += d; });
      while (!output.includes('running')) await Promise.race([once(child.stdout, 'data'), exited.then(() => assert.fail(output))]);
      const [host] = await table(probe.url, 'Ada');
      host.send({ t: 'addBot', level: 'easy' });
      host.send({ t: 'start' });
      await host.until(() => host.view);
      host.send('{ nonsense');
      await host.until(() => host.last('error'));

      const started = Date.now();
      child.kill('SIGTERM');
      assert.equal(await host.closed, 1001);
      assert.deepEqual(await exited, [0, null]);
      assert.ok(Date.now() - started < 1500);
      assert.ok(!output.includes(host.token));
    } finally {
      child.kill('SIGKILL');
    }
  });
});
