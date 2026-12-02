
const MAX_PLAYERS = 20;
const HEARTBEAT_TIMEOUT = 30000;

export class GameRooms {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Connect using WebSocket.", {
        headers: { "Content-Type": "text/plain" }
      });
    }

    const key = (url.searchParams.get("key") || crypto.randomUUID()).slice(0, 80);
    const name = (url.searchParams.get("name") || "Player")
      .replace(/[<>]/g, "").slice(0, 24);

    const game = (url.searchParams.get("game") || "default")
      .replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);

    const room = (url.searchParams.get("room") || "1").slice(0, 48);

    const existing = this.ctx.getWebSockets();
    const now = Date.now();

    const active = existing.filter(ws => {
      try {
        const p = ws.deserializeAttachment();
        return p && now - p.lastSeen < HEARTBEAT_TIMEOUT;
      } catch {
        return false;
      }
    });

    if (active.length >= MAX_PLAYERS) {
      return new Response("Room full", { status: 503 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    this.ctx.acceptWebSocket(server);

    server.serializeAttachment({
      key,
      name,
      game,
      room,
      lastSeen: now,
      state: { t: now }
    });

    server.send(JSON.stringify({
      type: "CONNECTED",
      room,
      count: active.length + 1
    }));

    this.broadcast();

    return new Response(null, {
      status: 101,
      webSocket: client
    });
  }

  webSocketMessage(ws, message) {
    let data;

    try {
      data = JSON.parse(message);
    } catch {
      return;
    }

    const player = ws.deserializeAttachment();
    if (!player) return;

    player.lastSeen = Date.now();

    if (data.type === "POS" && data.state && typeof data.state === "object") {
      const state = { t: Date.now() };

      for (const field of ["x", "y", "z", "r", "s", "v", "dd"]) {
        if (typeof data.state[field] === "number" &&
            Number.isFinite(data.state[field])) {
          state[field] = data.state[field];
        }
      }

      player.state = state;
    }

    ws.serializeAttachment(player);

    if (data.type === "LEAVE") {
      try { ws.close(1000, "Player left"); } catch {}
      return;
    }

    if (data.type === "POS" || data.type === "HEARTBEAT") {
      this.broadcast();
    }
  }

  webSocketClose() {
    this.broadcast();
  }

  webSocketError() {
    this.broadcast();
  }

  broadcast() {
    const now = Date.now();

    const players = this.ctx.getWebSockets().map(ws => {
      try {
        const p = ws.deserializeAttachment();

        if (!p || now - p.lastSeen > HEARTBEAT_TIMEOUT) return null;

        return {
          key: p.key,
          name: p.name,
          ...(p.state || {})
        };
      } catch {
        return null;
      }
    }).filter(Boolean);

    for (const ws of this.ctx.getWebSockets()) {
      try {
        const own = ws.deserializeAttachment();

        ws.send(JSON.stringify({
          type: "STATE",
          room: own?.room || "1",
          count: players.length,
          peers: players.filter(p => p.key !== own?.key)
        }));
      } catch {}
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/" || url.pathname === "/health") {
      return new Response("Eskogames multiplayer room is online!", {
        headers: {
          "Content-Type": "text/plain",
          "Access-Control-Allow-Origin": "*"
        }
      });
    }

    if (url.pathname !== "/ws") {
      return new Response("Not found", { status: 404 });
    }

    const game = (url.searchParams.get("game") || "default")
      .replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);

    const room = (url.searchParams.get("room") || "1").slice(0, 48);

    const id = env.GAME_ROOMS.idFromName(game + "-" + room);

    return env.GAME_ROOMS.get(id).fetch(request);
  }
};
