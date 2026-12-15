const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const crypto = require("crypto");

const players = require("./players");
const { createBot, decideBid, reactionTime, getRole } = require("./bots");

const { createChampionship, advanceChampionship, tickChampionship, setTeamTactic } = require("./championship");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, "public")));

const rooms = Object.create(null);
const timers = Object.create(null);

const INITIAL_TIME = 10000;
const BID_TIME = 3000;
const SQUAD_SIZE = 5;

function shuffle(array) {
  const result = [...array];

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }

  return result;
}

function updateRoom(room) {
  io.to(room.code).emit("roomUpdate", room);
}

function clearTimers(code) {
  if (!timers[code]) return;

  timers[code].forEach(clearTimeout);
  timers[code] = [];
}

function schedule(code, callback, delay) {
  if (!timers[code]) timers[code] = [];

  const timer = setTimeout(() => {
    if (timers[code]) timers[code] = timers[code].filter(t => t !== timer);
    callback();
  }, delay);
  timers[code].push(timer);
}

function hasKeeper(player) {
  return player.squad.some(p =>
    getRole(p.position) === "GK"
  );
}

function canBuy(player, target, amount = 1) {
  if (!player || !target) return false;

  const slots = SQUAD_SIZE - player.squad.length;
  const keeper = getRole(target.position) === "GK";

  if (slots <= 0 || !fits(player, target)) return false;
  if (keeper && hasKeeper(player)) return false;
  if (slots === 1 && !hasKeeper(player) && !keeper) {
    return false;
  }

  const reserve = slots - 1;

  return Number.isInteger(amount) &&
    amount >= 1 &&
    player.balance - amount >= reserve;
}

function eligiblePlayers(room) {
  const auction = room.auction;

  return room.players.filter(p =>
    !auction.passed.includes(p.id) &&
    p.id !== auction.leader &&
    canBuy(p, auction.player, auction.bid + 1)
  );
}

const FORMATIONS = {"1-3":["DEF","ATT","ATT","ATT"],"3-1":["DEF","DEF","DEF","ATT"],"2-2":["DEF","DEF","ATT","ATT"],"2-1-1":["DEF","DEF","MID","ATT"],"1-1-2":["DEF","MID","ATT","ATT"]};
function playerKey(p) { return String(p.id ?? p.name); }
function roles(p) {
  const positions = [p.position, ...(Array.isArray(p.positions) ? p.positions : typeof p.positions === "string" ? p.positions.split(/[,/;]+/) : [])];
  return [...new Set(positions.filter(Boolean).map(getRole))];
}
function fits(team, target, formation=team.formation||"2-2") {
 const squad=[...team.squad,...(target?[target]:[])], slots=[...FORMATIONS[formation],"GK"];
 function visit(i,used){return i===squad.length || slots.some((r,j)=>!used.includes(j)&&roles(squad[i]).includes(r)&&visit(i+1,[...used,j]));}
 return visit(0,[]);
}
function arrange(team) {
  const choices = [team.formation||"2-2"];
  let best = null;
  for (const formation of choices) {
    const slots = [...FORMATIONS[formation], "GK"];
    function visit(i, used, lineup, score) {
      if (i === slots.length) {
        if (!best || score > best.score) best = {formation, lineup:[...lineup], score};
        return;
      }
      visit(i+1, used, [...lineup,null], score);
      team.squad.forEach((p,j) => {
        if (!used.includes(j) && roles(p).includes(slots[i])) visit(i+1,[...used,j],[...lineup,playerKey(p)],score+100+(formation===team.formation?1:0));
      });
    }
    visit(0,[],[],0);
  }
  team.formation = best.formation;
  team.lineup = best.lineup;
}
function finishAuction(room) {
  clearTimers(room.code);
  room.auction = null;
  room.queue = [];
  if (room.players.length < 2) { room.status = "finished"; return updateRoom(room); }
  const used = new Set(room.players.flatMap(t => t.squad.map(playerKey)));
  room.recovery = [];
  for (const team of room.players) {
    while (team.squad.length < SQUAD_SIZE) {
      const needKeeper = !hasKeeper(team);
      const pool = players.filter(p => !used.has(playerKey(p)) && fits(team,p));
      pool.sort((a,b)=>(Number(a.overall)||0)-(Number(b.overall)||0));
      const p = pool[0];
      if (!p || team.balance < 1) break;
      used.add(playerKey(p)); team.balance--; team.squad.push({...p,price:1});
      room.recovery.push({team:team.name,player:p.name,price:1});
    }
    arrange(team);
  }
  room.status = "lineup";
  room.lineupDeadline = Date.now()+20000;
  updateRoom(room);
  schedule(room.code,()=>startChampionship(room),20000);
}
function startChampionship(room) {
  if (room.status !== "lineup") return;
  clearTimers(room.code);
  // Only players in legal lineup slots participate in the match.
  const teams = room.players.map(t=>({...t,squad:t.lineup.filter(Boolean).map(id=>t.squad.find(p=>playerKey(p)===id)).filter(Boolean)}));
  room.championship = createChampionship(teams);
  room.status = "championship";
  advanceChampionship(room.championship);
  updateRoom(room);
  function loop() {
    if (rooms[room.code]!==room || room.status!=="championship") return;
    tickChampionship(room.championship);
    if (room.championship.status === "finished") room.status = "champion";
    updateRoom(room);
    if (room.status === "championship") schedule(room.code,loop,250);
  }
  schedule(room.code,loop,250);
}

function nextPlayer(room) {
  clearTimers(room.code);

  if (room.players.every(p =>
    p.squad.length >= SQUAD_SIZE
  )) {
    return finishAuction(room);
  }

  let target;

  while (room.queue.length) {
    const candidate = room.queue.shift();

    if (room.players.some(p =>
      canBuy(p, candidate, 1)
    )) {
      target = candidate;
      break;
    }
  }

  if (!target) {
    return finishAuction(room);
  }

  room.round++;

  room.auction = {
    player: target,
    bid: 0,
    leader: null,
    passed: [],
    history: [],
    deadline: Date.now() + INITIAL_TIME,
    state: "active"
  };

  updateRoom(room);
  runAuction(room);
}

function closeAuction(room) {
  if (!room.auction ||
      room.auction.state !== "active") return;

  clearTimers(room.code);

  const auction = room.auction;

  auction.state = "closed";

  const winner = room.players.find(p =>
    p.id === auction.leader
  );

  if (winner && canBuy(
    winner,
    auction.player,
    auction.bid
  )) {
    winner.balance -= auction.bid;

    winner.squad.push({
      ...auction.player,
      price: auction.bid
    });

    arrange(winner);

    auction.result = winner.name + " contratou " +
      auction.player.name + " por R$ " + auction.bid;

  } else {
    auction.result = "Jogador não vendido";
  }

  updateRoom(room);

  schedule(room.code, () => {
    if (rooms[room.code] === room) {
      nextPlayer(room);
    }
  }, 2000);
}

function placeBid(room, playerId, amount) {
  const auction = room.auction;

  if (room.status !== "auction" ||
      !auction ||
      auction.state !== "active") return false;

  if (Date.now() >= auction.deadline) return false;

  const player = room.players.find(p =>
    p.id === playerId
  );

  if (!player) return false;
  if (auction.leader === playerId) return false;
  if (auction.passed.includes(playerId)) return false;
  if (!Number.isInteger(amount)) return false;
  if (amount <= auction.bid) return false;
  if (!canBuy(player, auction.player, amount)) {
    return false;
  }

  auction.bid = amount;
  auction.leader = playerId;
  auction.deadline = Date.now() + BID_TIME;

  auction.history.unshift({
    name: player.name,
    amount
  });

  auction.history = auction.history.slice(0, 10);

  updateRoom(room);
  runAuction(room);

  return true;
}

function passBid(room, playerId) {
  const auction = room.auction;

  if (!auction ||
      auction.state !== "active") return;

  if (Date.now() >= auction.deadline) return;

  if (!room.players.some(p => p.id === playerId)) return;

  if (auction.leader === playerId) return;
  if (auction.passed.includes(playerId)) return;

  auction.passed.push(playerId);

  updateRoom(room);
  runAuction(room);
}

function runAuction(room) {
  clearTimers(room.code);

  const auction = room.auction;

  if (!auction ||
      auction.state !== "active") return;

  const eligible = eligiblePlayers(room);

  if (!eligible.length) {
    return closeAuction(room);
  }

  const remaining = auction.deadline - Date.now();

  if (remaining <= 0) {
    return closeAuction(room);
  }

  schedule(room.code, () => {
    closeAuction(room);
  }, remaining);

  eligible.filter(p => p.bot).forEach(bot => {
    const delay = reactionTime(bot);

    if (delay >= remaining) return;

    schedule(room.code, () => {
      if (room.auction !== auction ||
          auction.state !== "active") return;

      const decision = decideBid(
        bot,
        auction.player,
        auction.bid,
        room.queue
      );

      if (decision.action === "bid" &&
          canBuy(bot, auction.player, decision.amount)) {

        if (placeBid(room, bot.id, decision.amount)) {
          return;
        }
      }

      passBid(room, bot.id);

    }, delay);
  });
}

io.on("connection", socket => {

  socket.on("createRoom", (data = {}) => {
    if (socket.data.room) return;

    const name = String(data.name || "")
      .trim().slice(0, 25);

    if (!name) return;

    let code;

    do {
      code = crypto.randomBytes(3)
        .toString("hex").toUpperCase();
    } while (rooms[code]);

    const room = {
      code,
      host: socket.id,
      status: "lobby",
      players: [{
        id: socket.id,
        name,
        balance: 100,
        squad: [],
        formation: "2-2", bot: false
      }],
      auction: null,
      queue: [],
      round: 0,
      total: 0
    };

    rooms[code] = room;

    socket.data.room = code;
    socket.join(code);
    socket.emit("roomJoined", code);

    updateRoom(room);
  });

  socket.on("joinRoom", (data = {}) => {
    if (socket.data.room) return;

    const code = String(data.code || "")
      .trim().toUpperCase();

    const name = String(data.name || "")
      .trim().slice(0, 25);

    const room = rooms[code];

    if (!name) return;

    if (!room) {
      return socket.emit(
        "gameError", "Sala não encontrada!"
      );
    }

    if (room.status !== "lobby") {
      return socket.emit(
        "gameError", "Jogo já iniciado!"
      );
    }

    if (room.players.length >= 10) {
      return socket.emit(
        "gameError", "Sala lotada!"
      );
    }

    room.players.push({
      id: socket.id,
      name,
      balance: 100,
      squad: [],
      formation: "2-2", bot: false
    });

    socket.data.room = code;
    socket.join(code);
    socket.emit("roomJoined", code);

    updateRoom(room);
  });

  socket.on("addBot", (data) => {
    const room = rooms[socket.data.room];

    if (!room || room.host !== socket.id) return;
    if (room.status !== "lobby") return;
    if (room.players.length >= 10) return;

    const difficulty =
      typeof data === "object" && data
        ? data.difficulty
        : "hard";

    const valid = [
      "easy", "normal", "hard", "legendary"
    ];

    const number = room.players
      .filter(p => p.bot).length + 1;

    room.players.push(createBot(
      number,
      valid.includes(difficulty)
        ? difficulty
        : "hard",
      room.players.map(p => p.name)
    ));

    updateRoom(room);
  });

  socket.on("startAuction", () => {
    const room = rooms[socket.data.room];

    if (!room || room.host !== socket.id) return;
    if (room.status !== "lobby") return;

    if (room.players.length < 2) {
      return socket.emit(
        "gameError",
        "Adicione pelo menos dois participantes."
      );
    }

    const count = room.players.length;

    const keepers = shuffle(players.filter(p =>
      getRole(p.position) === "GK"
    ));

    const others = shuffle(players.filter(p =>
      getRole(p.position) !== "GK"
    ));

    if (keepers.length < count ||
        others.length < count * 4) {
      return socket.emit(
        "gameError",
        "Banco de jogadores insuficiente."
      );
    }

    const selectedKeepers = keepers.slice(
      0, count + 3
    );

    const selectedOthers = others.slice(
      0, count * 10 - selectedKeepers.length
    );

    room.queue = shuffle([
      ...selectedKeepers,
      ...selectedOthers
    ]);

    room.total = room.queue.length;
    room.round = 0;
    room.status = "auction";

    nextPlayer(room);
  });

  socket.on("bid", (amount) => {
    const room = rooms[socket.data.room];

    if (!room) return;

    if (!placeBid(room, socket.id, Number(amount))) {
      socket.emit(
        "gameError", "Lance inválido ou saldo insuficiente."
      );
    }
  });

  socket.on("pass", () => {
    const room = rooms[socket.data.room];

    if (!room) return;

    passBid(room, socket.id);
  });

  socket.on("setLineup", (data = {}) => {
    const room = rooms[socket.data.room];
    if (!room || !["auction","lineup"].includes(room.status)) return;
    const team = room.players.find(p=>p.id===socket.id);
    const slots = Object.hasOwn(FORMATIONS,data.formation) ? [...FORMATIONS[data.formation],"GK"] : null;
    if (!team || !slots || !fits(team,null,data.formation) || (room.auction?.leader===team.id && !fits(team,room.auction.player,data.formation)) || !Array.isArray(data.lineup) || data.lineup.length!==5) return;
    const ids = data.lineup.filter(x=>x!==null);
    if (new Set(ids).size!==ids.length || !data.lineup.every((id,i)=>id===null || team.squad.some(p=>playerKey(p)===id && roles(p).includes(slots[i])))) return socket.emit("gameError","Posição inválida.");
    team.formation=data.formation; team.lineup=data.lineup; updateRoom(room); if(room.status==="auction" && room.auction?.state==="active") runAuction(room);
  });
  socket.on("startChampionship",()=>{
    const room=rooms[socket.data.room];
    if(room && room.host===socket.id) startChampionship(room);
  });
  socket.on("penaltyChoice", data=>{const room=rooms[socket.data.room]; const m=room?.championship?.matches.find(m=>m.id===data?.matchId); if(m && require("./match").choosePenalty(m,socket.id,data.corner)) updateRoom(room);});
  socket.on("changeTactic", tactic=>{
    const room=rooms[socket.data.room];
    if(room?.status==="championship" && typeof tactic==="string" && ["defensive","balanced","offensive","pressing"].includes(tactic)) {
      if(setTeamTactic(room.championship,socket.id,tactic)) updateRoom(room);
    }
  });

  socket.on("disconnect", () => {
    const code = socket.data.room;
    const room = rooms[code];

    if (!room) return;

    if (room.status === "lobby") {
      room.players = room.players.filter(p => p.id !== socket.id);
    } else {
      const team = room.players.find(p=>p.id===socket.id);
      if(team) { team.bot=true; team.disconnected=true; team.difficulty="normal"; team.personality="strategist"; }
      if(room.championship) {
        for(const t of room.championship.teams) if(t.id===socket.id) {t.bot=true;t.personality="strategist";}
        for(const m of room.championship.matches) for(const t of [m.home,m.away]) if(t.id===socket.id) {t.bot=true;t.personality="strategist";}
      }
    }

    const humans = room.players.filter(p => !p.bot);

    if (!humans.length) {
      clearTimers(code);
      delete timers[code];
      delete rooms[code];
      return;
    }

    if (room.host === socket.id) {
      room.host = humans[0].id;
    }

    if (room.auction &&
        room.auction.state === "active") {

      if (room.auction.leader === socket.id) {
        room.auction.leader = null;
        room.auction.bid = 0;
        room.auction.history = [];
      }

      updateRoom(room);
      runAuction(room);

    } else {
      updateRoom(room);
    }
  });

});

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log("Leilão de Craques V3.4 online!");
});
