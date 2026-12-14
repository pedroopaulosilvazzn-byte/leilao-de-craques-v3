const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, "public")));

const rooms = {};

function updateRoom(code) {
  io.to(code).emit("roomUpdate", rooms[code]);
}

io.on("connection", (socket) => {

  socket.on("createRoom", ({ name }) => {
    name = String(name || "").trim().slice(0, 25);
    if (!name) return;

    let code;

    do {
      code = Math.random().toString(36)
        .substring(2, 8).toUpperCase();
    } while (rooms[code]);

    rooms[code] = {
      code,
      host: socket.id,
      status: "lobby",
      players: [{
        id: socket.id,
        name,
        balance: 100,
        squad: [],
        bot: false
      }]
    };

    socket.join(code);
    socket.emit("roomJoined", code);
    updateRoom(code);
  });

  socket.on("joinRoom", ({ code, name }) => {
    code = String(code || "").trim().toUpperCase();
    name = String(name || "").trim().slice(0, 25);

    const room = rooms[code];

    if (!name) return;

    if (!room) {
      return socket.emit("gameError", "Sala não encontrada!");
    }

    if (room.status !== "lobby") {
      return socket.emit("gameError", "Jogo já iniciado!");
    }

    if (room.players.length >= 10) {
      return socket.emit("gameError", "Sala lotada!");
    }

    if (room.players.some(p => p.id === socket.id)) return;

    room.players.push({
      id: socket.id,
      name,
      balance: 100,
      squad: [],
      bot: false
    });

    socket.join(code);
    socket.emit("roomJoined", code);
    updateRoom(code);
  });

  socket.on("addBot", (code) => {
    const room = rooms[code];

    if (!room || room.host !== socket.id) return;
    if (room.status !== "lobby") return;
    if (room.players.length >= 10) return;

    room.players.push({
      id: "bot-" + Date.now(),
      name: "Bot " + (room.players.filter(p => p.bot).length + 1),
      balance: 100,
      squad: [],
      bot: true
    });

    updateRoom(code);
  });

  socket.on("disconnect", () => {
    for (const code in rooms) {
      const room = rooms[code];

      room.players = room.players.filter(
        p => p.id !== socket.id
      );

      const humans = room.players.filter(p => !p.bot);

      if (!humans.length) {
        delete rooms[code];
        continue;
      }

      if (room.host === socket.id) {
        room.host = humans[0].id;
      }

      updateRoom(code);
    }
  });

});

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log("Leilão de Craques online!");
});
