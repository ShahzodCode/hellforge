// The rules of a co-op room, shared by the local server (serve.js) and Cloudflare (worker.mjs).
// The server knows nothing about the game. It lets up to four players into a room and passes their messages on.
//
//   browser -> server   "*{...}" to everyone else, "2{...}" to player 2 only
//   server  -> browser  "1{...}" a message from player 1, or "{...}" news from the server itself:
//                       hi (you are in), join, left, closed (the host has gone), no (refused, and why)
//
// "ping" is answered with "pong", so quiet rooms stay open. A peer is { id, name, send(text), close() }. Player 0 made the room and hosts the fight.
export const MAX_PLAYERS = 4;
export const PROTOCOL = 3;        // goes up when old and new versions of the game can't play together
const MAX_SIZE = 64 * 1024;       // characters in one message
const MAX_RATE = 60;              // messages a second from one player; the game sends 15

const rates = new WeakMap();
export const ROOM_PATH = /^\/room\/([A-Z]{5})$/;
export const cleanName = (s) => String(s ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 14) || 'MARINE';

// Asks to enter. Gives { id, name } or { refuse }
export function enter(peers, query) {
  const version = Number(query.get('v'));
  if (version > PROTOCOL) return { refuse: 'The server runs an older version than this page. It has to be restarted or published again.' };
  if (version !== PROTOCOL) return { refuse: 'This page is out of date. Reload it and try again.' };
  const making = query.get('make') === '1';
  if (making && peers.length) return { refuse: 'taken' };
  if (!making && !peers.some((p) => p.id === 0)) return { refuse: 'There is no lobby with this code.' };
  if (peers.length >= MAX_PLAYERS) return { refuse: 'This lobby is full.' };
  let id = 0;
  while (peers.some((p) => p.id === id)) id++;
  return { id, name: cleanName(query.get('name')) };
}

export function welcome(peers, me, extra = {}) {
  const others = peers.filter((p) => p.id !== me.id);
  me.send(JSON.stringify({ t: 'hi', id: me.id, name: me.name, players: others.map(({ id, name }) => ({ id, name })), ...extra }));
  for (const p of others) p.send(JSON.stringify({ t: 'join', id: me.id, name: me.name }));
}

// `key` is any object that stays the same for this connection
export function relay(peers, me, text, key) {
  const now = Date.now(), r = rates.get(key) || { from: now, n: 0 };
  if (now - r.from > 1000) { r.from = now; r.n = 0; }
  r.n++;
  rates.set(key, r);
  if (r.n > MAX_RATE || typeof text !== 'string' || text.length > MAX_SIZE) { me.close(); return; }
  if (text === 'ping') { me.send('pong'); return; }
  const to = text[0], out = me.id + text.slice(1);
  if (to === '*') { for (const p of peers) if (p.id !== me.id) p.send(out); }
  else peers.find((p) => p.id !== me.id && String(p.id) === to)?.send(out);
}

export function leave(peers, me) {
  const rest = peers.filter((p) => p.id !== me.id);
  for (const p of rest) {
    p.send(JSON.stringify(me.id === 0 ? { t: 'closed' } : { t: 'left', id: me.id }));
    if (me.id === 0) p.close();
  }
}
