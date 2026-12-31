// The same co-op server for Cloudflare: one Durable Object per room. Publish with `npx wrangler deploy`.
// Rooms sleep while nobody talks (hibernation), so everything about a player is kept on their connection.
import { DurableObject } from 'cloudflare:workers';
import { ROOM_PATH, enter, welcome, relay, leave } from './room.mjs';

const PAGES = ['hellforge-two.vercel.app']; // copies of the game elsewhere that use these rooms, see src/net/link.js

export default {
  async fetch(request, env) {
    const url = new URL(request.url), room = url.pathname.match(ROOM_PATH);
    if (!room) return new Response('Not found', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    // Only the game's own pages, so nobody else's game uses up the free quota
    const origin = request.headers.get('Origin');
    const from = origin && URL.canParse(origin) ? new URL(origin).host : '';
    if (from !== url.host && !PAGES.includes(from)) return new Response('Forbidden', { status: 403 });
    return env.ROOMS.get(env.ROOMS.idFromName(room[1])).fetch(request);
  },
};

const peer = (ws) => {
  const info = ws.deserializeAttachment();
  return info && { ...info, send(text) { try { ws.send(text); } catch { /* closing */ } }, close() { try { ws.close(1000); } catch { /* closed */ } } };
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // answered without waking the room
  }

  peers(except) { return this.ctx.getWebSockets().filter((ws) => ws !== except).map(peer).filter(Boolean); }

  async fetch(request) {
    const [client, server] = Object.values(new WebSocketPair());
    const info = enter(this.peers(), new URL(request.url).searchParams);
    this.ctx.acceptWebSocket(server);
    if (info.refuse) {
      server.send(JSON.stringify({ t: 'no', why: info.refuse }));
      server.close(1000);
    } else {
      server.serializeAttachment(info);
      welcome(this.peers(), peer(server));
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, text) { const me = peer(ws); if (me) relay(this.peers(), me, text, ws); }

  webSocketClose(ws) { this.gone(ws); }

  webSocketError(ws) { this.gone(ws); }

  gone(ws) {
    const me = peer(ws);
    if (!me) return;
    ws.serializeAttachment(null); // said goodbye once
    leave(this.peers(ws), me);
    me.close();
  }
}
