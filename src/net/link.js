// The connection to a co-op room. Only this file knows how messages travel; to use another service, replace it
// (and server/). Rules of the room: server/room.mjs.
//
//   const link = await joinRoom(code, name, make)   throws an Error whose message can be shown to the player
//   link.hello = { id, name, players: [{ id, name }], home }
//   link.onMessage(from, data)   link.onNews(news)   link.onClose()
//   link.send(data)  to everyone else,  link.send(data, id)  to one player
//
// Add ?lag=80 to the address to try a slow connection: every message arrives 80 to 120 ms late.
export const PROTOCOL = 3; // same number as in server/room.mjs
// Vercel only hands out files and can't run rooms, so the page there uses the Cloudflare ones (server/worker.mjs lets it in)
const ROOMS = location.host === 'hellforge-two.vercel.app' ? 'hellforge.hellforge-crucible.workers.dev' : location.host;
const LETTERS = 'ABCDEFGHJKMNPQRSTVWXYZ';
const LAG = Number(new URLSearchParams(location.search).get('lag')) || 0;
const QUIET = 25000; // ms without a message after which a sign of life is sent, or the line would be cut

const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (n) => LETTERS[n % LETTERS.length]).join('');
export const tidyCode = (s) => s.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);

class Link {
  constructor(ws, code, hello) {
    Object.assign(this, { ws, code, hello, sentAt: performance.now(), due: 0 });
    this.onMessage = this.onNews = this.onClose = () => {};
    ws.onmessage = (e) => this.late(() => this.read(e.data));
    ws.onclose = () => this.late(() => { clearInterval(this.beat); if (!this.left) this.onClose(); });
    this.beat = setInterval(() => { if (performance.now() - this.sentAt > QUIET) this.raw('ping'); }, 5000);
  }

  late(run) {
    if (!LAG) { run(); return; }
    this.due = Math.max(this.due, performance.now() + LAG * (1 + Math.random() * 0.5)); // still in order
    setTimeout(run, this.due - performance.now());
  }

  read(text) {
    if (this.left || text === 'pong') return;
    if (text[0] === '{') this.onNews(JSON.parse(text));
    else this.onMessage(Number(text[0]), JSON.parse(text.slice(1)));
  }

  raw(text) {
    if (this.ws.readyState !== WebSocket.OPEN) return;
    this.sentAt = performance.now();
    this.ws.send(text);
  }

  send(data, to = '*') { this.raw(to + JSON.stringify(data)); }

  leave() { this.left = true; clearInterval(this.beat); this.ws.close(); }
}

function connect(code, name, make) {
  return new Promise((done, fail) => {
    const query = new URLSearchParams({ v: PROTOCOL, name, ...(make ? { make: 1 } : {}) });
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${ROOMS}/room/${code}?${query}`);
    const stop = setTimeout(() => { ws.close(); fail(new Error('The server does not answer. Try again in a moment.')); }, 10000);
    ws.onmessage = (e) => {
      clearTimeout(stop);
      const news = JSON.parse(e.data);
      if (news.t === 'hi') done(new Link(ws, code, news)); else fail(new Error(news.why));
    };
    ws.onclose = () => { clearTimeout(stop); fail(new Error('Could not reach the server. Check your connection.')); };
  });
}

export async function joinRoom(code, name, make = false) {
  if (!make) return connect(code, name, false);
  for (let tries = 0; ; tries++) {
    try { return await connect(newCode(), name, true); } catch (err) { if (err.message !== 'taken' || tries > 4) throw err; }
  }
}
