
export class GameRooms {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Eskogames WebSocket server is online!");
    }

    const url = new URL(request.url);
    const key = (url.searchParams.get("key") || crypto.randomUUID()).slice(0, 80);
    const name = (url.searchParams.get("name") || "Player")
      .replace(/[<>]/g, "")
      .slice(0, 24);

    if (this.ctx.getWebSockets().length >= 20) {
      return new Response("Room full", { status: 503 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      key,
      name,
      state: { t: Date.now() }
    });

    server.send(JSON.stringify({
      type: "CONNECTED",
      room: 1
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

    const player = ws.deserializeAttachment() || {
      key: crypto.randomUUID(),
      name: "Player",
      state: {}
    };

    if (data.type === "POS" && data.state) {
      const state = { t: Date.now() };

      for (const field of ["x", "y", "z", "r", "s", "v", "dd"]) {
        if (
          typeof data.state[field] === "number" &&
          Number.isFinite(data.state[field])
        ) {
          state[field] = data.state[field];
        }
      }

      player.state = state;
      ws.serializeAttachment(player);
      this.broadcast();

    } else if (data.type === "HEARTBEAT") {
      player.state = {
        ...(player.state || {}),
        t: Date.now()
      };
      ws.serializeAttachment(player);

    } else if (data.type === "LEAVE") {
      try {
        ws.close(1000, "Player left");
      } catch {}
    }
  }

  webSocketClose() {
    this.broadcast();
  }

  webSocketError() {
    this.broadcast();
  }

  broadcast() {
    const sockets = this.ctx.getWebSockets();

    const players = sockets.map(ws => {
      try {
        const p = ws.deserializeAttachment();

        return p
          ? { key: p.key, name: p.name, ...(p.state || {}) }
          : null;
      } catch {
        return null;
      }
    }).filter(Boolean);

    for (const ws of sockets) {
      try {
        const own = ws.deserializeAttachment();

        ws.send(JSON.stringify({
          type: "STATE",
          room: 1,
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
      return new Response(
        "Eskogames multiplayer room is online!",
        {
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "access-control-allow-origin": "*"
          }
        }
      );
    }

    if (url.pathname !== "/ws") {
      return new Response("Not found", { status: 404 });
    }

    const game = (url.searchParams.get("game") || "default")
      .replace(/[^a-zA-Z0-9_-]/g, "")
      .slice(0, 48) || "default";

    const id = env.GAME_ROOMS.idFromName(game);
    return env.GAME_ROOMS.get(id).fetch(request);
  }
};
