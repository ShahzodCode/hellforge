// Tiny zero-dependency server: `node serve.js` then open http://localhost:8080
// Hands out the game's files and runs the co-op rooms (rules in server/room.mjs).
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { accept } = require('./server/websocket.js');

const PORT = process.env.PORT || 8080;
const ROOT = __dirname;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  let urlPath;
  try { urlPath = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (/[\\/]\.|\0/.test(urlPath)) { res.writeHead(404); return res.end('Not found'); } // hidden files stay hidden
  let file = path.normalize(path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) { res.writeHead(404); return res.end('Not found'); }
    // The browser keeps files but asks each time whether they changed, so edits still show at once
    const tag = `"${stat.size.toString(36)}-${stat.mtimeMs.toString(36)}"`;
    const head = { 'Cache-Control': 'no-cache', ETag: tag };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, head); return res.end(); }
    res.writeHead(200, { ...head, 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Content-Length': stat.size });
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
});

// This computer's address on the home network, for inviting others
function homeAddress() {
  const all = Object.values(os.networkInterfaces()).flat().filter((a) => a.family === 'IPv4' && !a.internal);
  const best = all.find((a) => a.address.startsWith('192.168.')) || all.find((a) => a.address.startsWith('10.')) || all[0];
  return best ? `http://${best.address}:${PORT}` : '';
}

const rooms = new Map(); // code -> peers

// The rules are read again when their file changes, because the page always is: otherwise a server left running
// refuses its own pages as soon as PROTOCOL goes up. Lobbies made under the old rules play on but can't be joined.
let rulesTag;
async function loadRules() {
  const tag = fs.statSync(path.join(ROOT, 'server/room.mjs')).mtimeMs;
  const rules = await import(`./server/room.mjs?${tag}`);
  if (rulesTag !== tag) { rulesTag = tag; rooms.clear(); }
  return rules;
}

loadRules().then(() => {
  server.on('upgrade', async (req, raw) => {
    raw.on('error', () => {});
    let rules;
    try { rules = await loadRules(); } catch (err) { console.error(err); raw.destroy(); return; }
    const { ROOM_PATH, enter, welcome, relay, leave } = rules;
    let url, origin;
    try { url = new URL(req.url, `http://${req.headers.host}`); origin = new URL(req.headers.origin); } catch { raw.destroy(); return; }
    const code = url.pathname.match(ROOM_PATH)?.[1];
    if (!code || origin.host !== req.headers.host) { raw.destroy(); return; } // only pages from this server
    const socket = accept(req, raw);
    if (!socket) return;
    const peers = rooms.get(code) || [], info = enter(peers, url.searchParams);
    if (info.refuse) { socket.send(JSON.stringify({ t: 'no', why: info.refuse })); socket.close(); return; }
    const me = { ...info, send: (text) => socket.send(text), close: () => socket.close() };
    peers.push(me);
    rooms.set(code, peers);
    socket.on('message', (text) => relay(peers, me, text, socket));
    socket.on('close', () => {
      peers.splice(peers.indexOf(me), 1);
      if (rooms.get(code) === peers && (!peers.length || me.id === 0)) rooms.delete(code);
      leave([...peers], me);
    });
    welcome(peers, me, { home: homeAddress() });
  });
  server.listen(PORT, () => {
    console.log(`HELLFORGE running at http://localhost:${PORT}`);
    if (homeAddress()) console.log(`Friends on the same Wi-Fi: ${homeAddress()}`);
  });
});
