# Tumbledeck

A 3D online card game for 2 to 6 players. Match suits and numbers, trip up your friends with Skips, Flips, Plus Twos
and Prisms, call "Last card!" in time, and be first to empty your hand.

- **Play online:** create a room and share its 4-letter code or invite link. No accounts.
- **Play with bots:** add easy, normal or sharp bots to any room, or practice alone without a server.
- **Pick your world:** a floating sky island, a cozy night lounge or a deep space station. Each player chooses their own in
  Options and can switch mid-game.
- **Optional rules:** stack draw cards, jump in, swap and rotate hands, draw until playable.
- **Drop out and come back:** refresh or lose your connection and you get your seat back. A bot covers for you meanwhile.

Tumbledeck is an original game with its own name, suits, card designs, characters and worlds.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
```

```bash
npm run build
```

```bash
npm start
```

Open http://localhost:8080. To try multiplayer alone, open a second browser window.

To work on the code, use `npm run dev` instead and open the address Vite prints. It reloads as you edit.

## Put it online

The server is one Node.js process that serves the page and runs the rooms. Rooms live in memory, so **run exactly one
instance**; a restart or deploy ends the games in progress. No database or secrets are needed.

**Render**

1. Push this code to a GitHub repository, with `render.yaml` at the top level.
2. On [Render](https://dashboard.render.com), choose New, then Blueprint, and pick the repository.
3. Share the address Render gives you. On the free plan the server sleeps when nobody is playing, so the first visit after
   a break is slow.

**Fly.io**

Change `app` in `fly.toml` to a name of your own, then:

```bash
fly launch --copy-config --ha=false
```

**Anywhere that runs Docker**

```bash
docker build -t tumbledeck .
```

```bash
docker run -p 8080:8080 tumbledeck
```

The host must support WebSockets. `PORT` sets the port (default 8080), and `/healthz` reports whether the server is up.

## How it is put together

| Path | What it does |
|---|---|
| `shared/engine.js` | The rules. Pure functions, no timers or network |
| `shared/bots.js` | Bot decisions, made only from what that player could see |
| `shared/rooms.js` | Rooms, seats, reconnecting and turn timers. Runs on the server, and in the browser for practice |
| `server/` | HTTP and WebSocket server |
| `client/src/scene/` | The three.js table, cards, animations, worlds and characters |
| `client/src/ui/` | Menus, lobby, in-game controls and options |
| `client/src/audio/` | Sound effects and music, synthesized in the browser |
| `docs/CONTRACT.md` | Rules, message formats and module interfaces in detail |

The server decides everything. Each player is sent only their own hand, so hidden cards can't be read from the browser.

## Test it

```bash
npm test
```

This covers every rule, thousands of simulated bot rounds, and full games over real connections.

`npm run build:demo` makes a bots-only copy in `dist-demo/` that works on any static host.
