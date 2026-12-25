# Tumbledeck: how it works

How the pieces of Tumbledeck fit together: the rules, the messages between server and browser, and what each module
exposes. Plain ES modules with JSDoc types and no framework. Suits, colors and names come from `shared/cards.js`.

## Rules

- 2-6 players, 7 cards each, 112-card deck. The starter card is always a number card.
- On your turn: play a card matching the active suit, or the same number, or the same action kind; or a prism card
  (any time, choose a suit). Otherwise draw one. If the drawn card is playable you may play THAT card or pass.
- `skip`: next player loses a turn. `flip`: direction reverses (with 2 players it acts as a skip, so you go again).
- `plus2` / `prism4`: next player draws 2 / 4 and loses their turn.
- Going down to one card: you must `call` "Last card!". You may call when you hold 2 cards on your turn with a playable card, or
  any time while `vulnerable`. If you play down to 1 card without having called you become `vulnerable` until you call, someone
  catches you (you draw 2), your hand size changes, or your next turn starts. With 2 players a skip or flip gives
  you the turn again at once; you stay `vulnerable` through that extra turn until you act.
- `called` resets when your hand goes above 2 cards or is swapped. A hand of one received by swap/rotate is not vulnerable.
- First empty hand wins the round immediately; the last card's effect does not happen. Winner scores the sum of
  `cardPoints` left in all other hands.
- Draw pile empty: reshuffle all discards except the top. If still short, draw what exists. A turn that can draw nothing passes.

Optional (`rules` flags):
- `stacking`: a draw card creates `pendingDraw` instead of resolving. The next player may answer plus2 with plus2 or prism4,
  and prism4 with prism4 only; otherwise they `draw`, taking the full total and losing their turn.
- `jumpIn`: any player other than the current one may play a non-prism card IDENTICAL to the top card (same suit, kind, value). Play continues
  from the jumper. Allowed during phase `drawn` too. Applies to plus2 on a pending stack only when `stacking` is on.
- `sevenZero`: a 7 needs `targetId` and swaps hands with them. A 0 passes all hands one seat in the direction of play.
- `drawUntilPlayable`: a turn draw continues until a playable card is found (then play that card or pass).

## `shared/engine.js` (pure; no timers, no I/O, no Node or DOM APIs)

```js
export class RuleError extends Error { code } // 'not_your_turn' | 'illegal_card' | 'need_suit' | 'need_target' | 'bad_action' | 'game_over'
export function createGame({ players: [{ id }], rules, rng = Math.random, firstIndex = 0 }) // -> { state, events }
export function applyAction(state, playerId, action) // mutates state, returns Event[]; throws RuleError BEFORE mutating anything
export function getView(state, playerId) // -> GameView, containing nothing that playerId should not know
export function redactEvent(event, viewerId) // -> Event safe for that viewer (or null)
export function scoreRound(state) // -> points for the winner
```

`state.rng` holds the rng for reshuffles. Actions:

```js
{ type: 'play', cardId, suit?, targetId? }  // suit for prisms, targetId for a 7 under sevenZero (not needed when it is your last card)
{ type: 'draw' }   // phase 'play' only. Also "take the stack"
{ type: 'pass' }   // phase 'drawn' only
{ type: 'call' }
{ type: 'catch', targetId }
```

### GameView

```js
{
  you: playerId,
  phase: 'play' | 'drawn' | 'over',
  direction: 1 | -1,             // 1 = increasing seat index
  currentId, winnerId: null|id, points: 0,
  players: [{ id, count, called, vulnerable }],   // seat order; NO card data
  hand: Card[],                  // yours, in the order received
  top: Card, suit: Suit,         // active suit (differs from top.suit after a prism)
  discardCount, drawCount, pendingDraw: 0,
  drawnCardId: null|id,          // only for the viewer who drew it
  rules,
  legal: {
    plays: { [cardId]: { needsSuit: bool, needsTarget: bool, jumpIn: bool } }, // everything you may play right now
    canDraw, canPass, canCall, catchable: playerId[],
  },
}
```

### Events, in the order they should be animated

```js
{ type: 'start', top: Card, firstId, handSize }
{ type: 'play', playerId, card, suit, jumpIn }        // suit = active suit after the play
{ type: 'draw', playerId, count, reason: 'turn'|'effect'|'stack'|'caught', cards?: Card[] } // cards only for playerId
{ type: 'skip', playerId }                            // the player who lost a turn
{ type: 'flip', direction }
{ type: 'stack', amount }                             // new pendingDraw total
{ type: 'swap', a, b }
{ type: 'rotate', direction }
{ type: 'call', playerId }
{ type: 'catch', playerId, targetId }                 // catcher, target. A 'draw' reason 'caught' follows
{ type: 'pass', playerId }
{ type: 'reshuffle' }
{ type: 'turn', playerId }                            // whose turn begins now; last unless the game ended
{ type: 'win', playerId, points }                     // always last
```

## `shared/bots.js`

```js
export function chooseBotAction(view, level, rng = Math.random) // -> Action. view is a GameView (bots never see hidden cards). Call on its turn.
export function botReaction(view, level, rng) // -> Action|null: off-turn call / catch / jump-in it wants to make now, given this view
export const BOT_NAMES // ~20 short original names
```

## `shared/rooms.js` (transport-agnostic; runs in Node AND in the browser for offline practice)

No Node imports. Uses `setTimeout`, `Date.now`, `globalThis.crypto.getRandomValues`.

```js
export class RoomManager {
  constructor({ botDelay = [900, 1900], rng, reconnectMs = 60_000, now } = {})
  connect(send) // send(messageObject). -> { receive(messageObject), close() }
  dispose()     // clears all timers
}
```

### Protocol (JSON over WebSocket at `/ws`; `t` is the message type)

Client to server:

```js
{ t: 'hello', name, avatar, token? }     // first message; token resumes a session. Repeat later to change name/avatar
{ t: 'create' } | { t: 'join', code } | { t: 'leave' }
{ t: 'settings', rules?: {…}, turnSeconds? }      // host, in lobby or between rounds
{ t: 'addBot', level } | { t: 'removeSeat', playerId }  // host, in lobby or between rounds; people (not bots) also mid-round
{ t: 'start' }                                   // host; also starts the next round when status is 'over'
{ t: 'action', action } | { t: 'emote', id } | { t: 'ping' }
```

Server to client:

```js
{ t: 'welcome', playerId, token, resumed: bool }
{ t: 'room', room }                       // on every room change
{ t: 'game', view, events, turnEndsAt, serverNow }  // epoch ms; turnEndsAt null when there is no timer. events redacted for the viewer
{ t: 'emote', playerId, id }
{ t: 'left', reason: 'left'|'removed'|'closed' }
{ t: 'error', code, message }             // message is player-readable. codes: 'no_room','room_full','in_progress','not_host','bad_message', RuleError codes, 'rate_limited'
{ t: 'pong' }
```

```js
room = { code, hostId, status: 'lobby'|'playing'|'over', rules, turnSeconds, maxSeats: 6,
  seats: [{ id, name, avatar, isBot, level, connected, wins, points }] }  // seat order = turn order
```

- Codes: 4 letters from an unambiguous alphabet without vowels (no accidental words). Case-insensitive on join.
- Disconnect or leave mid-round: a bot plays that seat, at once after leaving or 6 seconds after a disconnect (`connected: false`; name kept). A resume with the token gives it back.
  Mid-round leavers are dropped from the seats when the round ends. Lobby disconnects are dropped after `reconnectMs`.
- Host leaves: host passes to the next connected human. No humans connected: the room is deleted after `reconnectMs`.
- Joining a room that is mid-round: error `in_progress`.
- Turn timer: on timeout the server takes the stack / draws, then passes. The next round starts from the previous winner's left.

## `client/src/scene/index.js`

World units: table top is the plane y=0, a disc of radius 4 centred on the origin. The local player sits at +z. Other
seats are spread around a ring of radius 5.6. Cards are 0.92 wide x 1.34 tall x 0.03 thick. Avatars stand at ring
radius 5.6 with their base at y=-1.1. Default camera: position (0, 6.2, 8.6), target (0, 0, 0.4), fov 42 (pulled back on portrait screens).

```js
export function createScene({ canvas, themeId, quality /* 'low'|'medium'|'high' */, reducedMotion,
  onCard(cardId), onDeck(), onSeat(playerId) }) // -> SceneApi

SceneApi = {
  setTheme(themeId), setQuality(q), setReducedMotion(bool),
  setMode('menu'|'table'),        // menu: slow orbit around an attractive idle table with floating cards
  setSeats(seats, youId),         // room.seats: shows avatars in lobby and in game
  sync(view, events),             // queue animation of events, then settle exactly on view. Safe to call faster than it animates
  setTargeting(playerIds|null),   // highlight seats that can be picked for a swap
  setFocusCard(cardId|null),      // keyboard focus highlight, same as hover
  emote(playerId, id),            // avatar reaction
  onLayout(cb),                   // cb(Map<playerId, {x, y, visible}>) in CSS px each frame that positions changed, anchor above each avatar's head
  clear(),                        // remove cards (back to lobby)
  dispose(),
}
```

`view` is authoritative: after the queue drains, what is on screen must equal the latest view. If the queue falls more than
~3 updates behind, speed up or snap. Sounds are not the scene's job, but it exposes `onCue(cb)`: cb(name) with
'deal' | 'play' | 'draw' | 'shuffle' | 'swap' | 'land' at the moment each visual happens.

## `client/src/scene/themes/index.js`

```js
export const THEMES = { island: {...}, lounge: {...}, station: {...} } // each: { id, name, blurb, build }
build({ quality }) -> {
  group,                     // THREE.Group: environment, table (top at y=0, r=4), lights. One key light casts shadows covering r=6.5
  background, fog,           // THREE.Color | Texture | null; THREE.Fog | null
  exposure,                  // ACES tone mapping exposure
  bloom: { strength, radius, threshold },
  palette: { accent, glow, felt },   // hex numbers for effects
  update(dt, t), dispose(),
}
```

Keep the volume within radius 6.5 and above y=0 clear apart from low table trim, and keep the camera's path (orbit radius ~10.6, heights 3 to 9) clear.

## `client/src/scene/avatars.js`

```js
export function buildAvatar(avatarId) // -> { group, headY, update(dt, t), setActive(bool), react(emoteId), dispose() }
```

Origin at the base, faces +z, about 2.3 tall and 1.5 wide.

## `client/src/ui/index.js`

```js
export function createUI({ root, options, on }) // -> UiApi
```

`options` is the current options object; the UI edits it and reports through `on.options(patch)`:

```js
options = { theme: 'island'|'lounge'|'station', quality: 'low'|'medium'|'high', reducedMotion: bool,
  music: 0..1, sfx: 0..1, name, avatar }
on = { options(patch), create(), join(code), practice(botCount, level), leave(), settings(patch), addBot(level), removeSeat(id),
  start(), action(action), emote(id), focusCard(cardId|null), targeting(playerIds|null) }

UiApi = {
  setStatus('connecting'|'online'|'offline'),
  setRoom(room|null, youId),
  setView(view|null, { turnEndsAt, clockOffset }),   // clockOffset = serverNow - Date.now()
  events(events, view),       // log lines, toasts, callouts
  setLayout(map),             // from scene.onLayout: positions seat name plates
  tryPlay(cardId),            // called when a 3D card is clicked: validates with view.legal, opens the suit or target picker, then on.action
  tryDraw(),                  // deck clicked
  pickSeat(playerId),         // avatar clicked: completes a swap target, or catches when catchable
  emote(playerId, id), error({ code, message }), setOptions(options),
  setJoinCode(code),          // prefill from an invite link
}
```

## `client/src/audio/index.js`

```js
export function createAudio({ music, sfx }) // -> { unlock(), setVolumes({music, sfx}), setTheme(themeId), play(name) }
```

Everything synthesized with WebAudio; no audio files. Names: scene cues plus 'click','yourTurn','call','catch','skip','flip','stack','win','lose','emote','error','tick'.
