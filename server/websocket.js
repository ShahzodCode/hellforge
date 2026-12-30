// The little of the WebSocket protocol (RFC 6455) that the game needs, so the server works without installing
// anything: text messages, ping and close. accept() returns null when the request isn't a proper handshake.
const { createHash } = require('crypto');
const { EventEmitter } = require('events');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const LIMIT = 128 * 1024; // bytes in one message
const TEXT = 1, CLOSE = 8, PING = 9, PONG = 10;

class Socket extends EventEmitter {
  constructor(raw) {
    super();
    this.raw = raw;
    this.data = Buffer.alloc(0);
    this.parts = [];
    this.size = 0;
    this.open = true;
    this.alive = true;
    raw.setNoDelay(true); // small messages go out at once
    raw.on('data', (d) => this.read(d));
    raw.on('error', () => this.end());
    raw.on('close', () => this.end());
    this.beat = setInterval(() => { // drops players whose computer or network has gone
      if (!this.alive) { this.end(); return; }
      this.alive = false;
      this.frame(PING, Buffer.alloc(0));
    }, 10000);
  }

  read(chunk) {
    this.alive = true;
    this.data = Buffer.concat([this.data, chunk]);
    while (this.open && this.data.length >= 2) {
      const d = this.data, last = d[0] & 0x80, op = d[0] & 0x0f;
      let len = d[1] & 0x7f, at = 2;
      if (!(d[1] & 0x80) || d[0] & 0x70) { this.close(1002); return; } // browsers always mask, and no extensions
      if (len === 126) { if (d.length < 4) return; len = d.readUInt16BE(2); at = 4; }
      else if (len === 127) { if (d.length < 10) return; len = Number(d.readBigUInt64BE(2)); at = 10; }
      if (len > LIMIT || this.size + len > LIMIT) { this.close(1009); return; }
      if (d.length < at + 4 + len) return;
      const mask = d.subarray(at, at + 4), body = Buffer.from(d.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < len; i++) body[i] ^= mask[i & 3];
      this.data = d.subarray(at + 4 + len);
      if (op === CLOSE) { this.close(1000); return; }
      if (op === PING) this.frame(PONG, body);
      else if (op === TEXT || op === 0) {
        this.parts.push(body);
        this.size += len;
        if (last) { const text = Buffer.concat(this.parts).toString('utf8'); this.parts = []; this.size = 0; this.emit('message', text); }
      } else if (op !== PONG) { this.close(1003); return; }
    }
  }

  frame(op, body) {
    if (!this.open || this.raw.destroyed) return;
    const n = body.length;
    const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : Buffer.alloc(10);
    if (n >= 65536) { head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
    this.raw.write(Buffer.concat([head, body]));
  }

  send(text) { this.frame(TEXT, Buffer.from(text)); }

  close(code = 1000) {
    if (!this.open) return;
    this.frame(CLOSE, Buffer.from([code >> 8, code & 255]));
    this.raw.end();
    this.end(false);
  }

  end(cut = true) {
    if (!this.open) return;
    this.open = false;
    clearInterval(this.beat);
    if (cut) this.raw.destroy();
    this.emit('close');
  }
}

exports.accept = (req, raw) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade).toLowerCase() !== 'websocket' || req.headers['sec-websocket-version'] !== '13') { raw.destroy(); return null; }
  const answer = createHash('sha1').update(key + GUID).digest('base64');
  raw.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${answer}\r\n\r\n`);
  return new Socket(raw);
};
