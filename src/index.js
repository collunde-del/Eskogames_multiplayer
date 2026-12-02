
export class GameRooms {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Eskogames multiplayer room is online!");
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    const players = this.ctx.getWebSockets();

    if (players.length >= 20) {
      return new Response("Room full", { status: 503 });
    }

    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({ type: "CONNECTED" }));

    return new Response(null, {
      status: 101,
      webSocket: client
    });
  }

  webSocketMessage(socket, message) {
    for (const player of this.ctx.getWebSockets()) {
      if (player !== socket) {
        try {
          player.send(message);
        } catch {}
      }
    }
  }

  webSocketClose(socket) {
    try {
      socket.close();
    } catch {}
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (!url.pathname.startsWith("/room/")) {
      return new Response("Eskogames Multiplayer Server Online!");
    }

    const roomName = url.pathname.slice(6);

    if (!roomName || roomName.length > 64) {
      return new Response("Invalid room", { status: 400 });
    }

    const id = env.GAME_ROOMS.idFromName(roomName);
    const room = env.GAME_ROOMS.get(id);

    return room.fetch(request);
  }
};
