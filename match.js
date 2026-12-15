const { getRole } = require("./bots");
const TACTICS = {
  defensive: {
    attack: 0.75,
    defense: 1.30,
    possession: 0.90,
    fatigue: 0.65
  },
  balanced: {
    attack: 1,
    defense: 1,
    possession: 1,
    fatigue: 1
  },
  offensive: {
    attack: 1.30,
    defense: 0.80,
    possession: 1.10,
    fatigue: 1.20
  },
  pressing: {
    attack: 1.20,
    defense: 1.10,
    possession: 1.25,
    fatigue: 1.85
  }
};

const FORMATIONS = {
  "1-3": { attack: 1.20, defense: 0.80 },
  "3-1": { attack: 0.80, defense: 1.20 },
  "2-2": { attack: 1.00, defense: 1.00 },
  "2-1-1": { attack: 0.95, defense: 1.10 },
  "1-1-2": { attack: 1.10, defense: 0.95 }
};

function random(min, max) {
  return min + Math.random() * (max - min);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function isKeeper(player) {
  return ["GK", "GOL"].includes(
    String(player.position).toUpperCase()
  );
}

function attribute(player, key) {
  const value = Number(
    player.attributes?.[key] ??
    player[key] ??
    player.overall ??
    70
  );

  return Number.isFinite(value) ? value : 70;
}

function createTeam(player) {
  return {
    id: player.id,
    name: player.name,
    bot: player.bot,
    personality: player.personality,
    squad: player.squad.map(p => ({
      ...p,
      matchRole: ({"1-3":["DEF","ATT","ATT","ATT","GK"],"3-1":["DEF","DEF","DEF","ATT","GK"],"2-2":["DEF","DEF","ATT","ATT","GK"],"2-1-1":["DEF","DEF","MID","ATT","GK"],"1-1-2":["DEF","MID","ATT","ATT","GK"]}[player.formation] || [])[player.lineup?.indexOf(String(p.id ?? p.name)) ?? -1] || getRole(p.position),
      energy: 100,
      goals: 0,
      assists: 0
    })),
    formation: FORMATIONS[player.formation]
      ? player.formation : "2-2",
    tactic: "balanced",
    score: 0,
    stats: {
      shots: 0,
      onTarget: 0,
      saves: 0,
      possession: 50,
      passes: 0,
      tackles: 0
    }
  };
}

function createMatch(home, away, knockout = false) {
  return {
    id: Math.random().toString(36).slice(2),
    home: createTeam(home),
    away: createTeam(away),
    minute: 0,
    status: "playing",
    knockout,
    winner: null,
    penalties: null,
    events: [{
      minute: 0,
      text: "A bola vai rolar!"
    }]
  };
}

function addEvent(match, text, type = "normal") {
  match.events.unshift({
    minute: match.minute,
    text,
    type
  });

  match.events = match.events.slice(0, 40);
}

function changeTactic(match, teamId, tactic) {
  if (match.status !== "playing") return false;
  if (!TACTICS[tactic]) return false;

  const team = [match.home, match.away]
    .find(t => t.id === teamId);

  if (!team) return false;
  if (team.tactic === tactic) return true;

  team.tactic = tactic;

  const names = {
    defensive: "Defensivo",
    balanced: "Equilibrado",
    offensive: "Ofensivo",
    pressing: "Pressão constante"
  };

  addEvent(
    match,
    team.name + " mudou para " + names[tactic],
    "tactic"
  );

  return true;
}

function strength(team) {
  const tactic = TACTICS[team.tactic];
  const formation = FORMATIONS[team.formation];

  const outfield = team.squad.filter(p => !isKeeper(p));
  const keeper = team.squad.find(isKeeper);

  let attack = 0;
  let defense = 0;
  let control = 0;

  outfield.forEach(p => {
    const energy = 0.65 + p.energy / 285;
    const role = p.matchRole;
    const weights = {DEF:[.60,1.35,.95],MID:[.95,.95,1.35],ATT:[1.35,.55,1]}[role] || [1,1,1];

    attack += (
      attribute(p, "shooting") * 0.40 +
      attribute(p, "dribbling") * 0.25 +
      attribute(p, "pace") * 0.20 +
      attribute(p, "passing") * 0.15
    ) * energy * weights[0];

    defense += (
      attribute(p, "defending") * 0.65 +
      attribute(p, "physical") * 0.35
    ) * energy * weights[1];

    control += (
      attribute(p, "passing") * 0.60 +
      attribute(p, "dribbling") * 0.40
    ) * energy * weights[2];
  });

  return {
    attack: attack / 4 *
      tactic.attack * formation.attack,

    defense: defense / 4 *
      tactic.defense * formation.defense,

    control: control / 4 * tactic.possession,

    goalkeeper: keeper
      ? attribute(keeper, "goalkeeping") *
        (0.65 + keeper.energy / 285)
      : 20
  };
}

function choosePlayer(team, key) {
  const players = team.squad.filter(p => !isKeeper(p));

  if (!players.length) return null;

  const weights = players.map(p =>
    Math.max(1, Math.pow(attribute(p, key) / 70, 3) * 70 * p.energy / 100 * (key === "shooting" ? ({ATT:2,MID:1,DEF:.45}[p.matchRole]||1) : 1))
  );

  let roll = Math.random() *
    weights.reduce((a, b) => a + b, 0);

  for (let i = 0; i < players.length; i++) {
    roll -= weights[i];

    if (roll <= 0) return players[i];
  }

  return players[players.length - 1];
}

function simulateAttack(match, attacking, defending) {
  const a = strength(attacking);
  const d = strength(defending);

  const shooter = choosePlayer(attacking, "shooting");

  if (!shooter) return;

  const chance = clamp(
    0.53 + (a.attack - d.defense) / 130,
    0.15,
    0.90
  );

  if (Math.random() > chance) {
    defending.stats.tackles++;

    addEvent(
      match,
      defending.name + " recupera a bola."
    );

    return;
  }

  attacking.stats.shots++;

  const accuracy = clamp(
    attribute(shooter, "shooting") / 125 *
    shooter.energy / 100,
    0.20,
    0.85
  );

  if (Math.random() > accuracy) {
    addEvent(
      match,
      shooter.name + " finaliza para fora!"
    );

    return;
  }

  attacking.stats.onTarget++;

  const goalChance = clamp(
    0.30 +
    (a.attack - d.defense) / 250 +
    (attribute(shooter, "shooting") -
      d.goalkeeper) / 220,
    0.08,
    0.75
  );

  if (Math.random() < goalChance) {
    attacking.score++;
    shooter.goals++;

    const assistant = choosePlayer(
      attacking, "passing"
    );

    if (assistant && assistant !== shooter) {
      assistant.assists++;
    }

    addEvent(
      match,
      "GOOOOL! " + shooter.name +
      " marca para " + attacking.name + "!",
      "goal"
    );

  } else {
    defending.stats.saves++;

    const keeper = defending.squad.find(isKeeper);

    addEvent(
      match,
      (keeper?.name || defending.name) +
      " faz uma grande defesa!",
      "save"
    );
  }
}

function botStrategy(match, team, opponent) {
  if (!team.bot) return;

  let tactic = "balanced";

  if (match.minute >= 65 &&
      team.score < opponent.score) {
    tactic = "offensive";

    if (match.minute >= 80) {
      tactic = "pressing";
    }

  } else if (match.minute >= 70 &&
             team.score > opponent.score) {
    tactic = "defensive";

  } else if (team.personality === "defensive") {
    tactic = "defensive";

  } else if (team.personality === "offensive" ||
             team.personality === "galactic") {
    tactic = "offensive";

  } else if (team.personality === "aggressive") {
    tactic = "pressing";
  }

  const energy = team.squad.reduce(
    (sum, p) => sum + p.energy, 0
  ) / Math.max(1, team.squad.length);

  if (energy < 35 && tactic === "pressing") {
    tactic = "balanced";
  }

  changeTactic(match, team.id, tactic);
}

const secret = new WeakMap();
function penaltyShootout(match) {
 match.status="penalties"; match.penalties={home:0,away:0,kicks:[],turn:0,deadline:Date.now()+3000,ready:[]}; secret.set(match,{});
}
function choosePenalty(m,id,corner){
 if(m.status!=="penalties" || !Number.isInteger(corner)||corner<0||corner>4||![m.home.id,m.away.id].includes(id)||m.penalties.reveal||Date.now()>=m.penalties.deadline)return false;
 const choices=secret.get(m); if(Object.hasOwn(choices,id))return false; choices[id]=corner; m.penalties.ready.push(id); return true;
}
function tickPenalty(m){
 if(m.status!=="penalties")return;
 const p=m.penalties, now=Date.now();
 if(p.reveal){if(now<p.deadline)return; if(p.turn>=10 && p.turn%2===0 && p.home!==p.away){m.winner=p.home>p.away?m.home.id:m.away.id;m.status="finished";return;} p.reveal=null;p.ready=[];p.deadline=now+3000;secret.set(m,{});return;}
 const choices=secret.get(m); for(const t of [m.home,m.away])if(t.bot&&!Object.hasOwn(choices,t.id))choosePenalty(m,t.id,Math.floor(Math.random()*5));
 if(now<p.deadline && p.ready.length<2)return;
 const h=p.turn%2===0, shooter=h?m.home:m.away, keeper=h?m.away:m.home;
 const shot=choices[shooter.id]??Math.floor(Math.random()*5), dive=choices[keeper.id]??Math.floor(Math.random()*5), scored=shot!==dive;
 if(scored)p[h?"home":"away"]++;p.kicks.push({team:shooter.name,scored,shot,dive});p.turn++;p.reveal={shot,dive,scored};p.deadline=now+1800;
}
function finishMatch(match) {
  match.status = "finished";

  if (match.home.score > match.away.score) {
    match.winner = match.home.id;

  } else if (match.away.score > match.home.score) {
    match.winner = match.away.id;

  } else if (match.knockout) {
    penaltyShootout(match);
  }

  addEvent(match, "Fim de jogo!", "finish");
}

function tickMatch(match) {
  if (match.status !== "playing") return match;

  match.minute = Math.min(90, match.minute + 1);

  if (match.minute === 1 ||
      match.minute % 10 === 0) {
    botStrategy(match, match.home, match.away);
    botStrategy(match, match.away, match.home);
  }

  [match.home, match.away].forEach(team => {
    team.squad.forEach(p => {
      const fatigue = TACTICS[team.tactic].fatigue;

      const stamina = clamp(
        attribute(p, "physical") / 85,
        0.60,
        1.20
      );

      p.energy = Math.max(
        15,
        p.energy - random(0.20, 0.65) *
        fatigue / stamina
      );
    });
  });

  const home = strength(match.home);
  const away = strength(match.away);

  const possession = clamp(
    home.control /
    Math.max(1, home.control + away.control),
    0.25,
    0.75
  );

  match.home.stats.possession =
    Math.round(possession * 100);

  match.away.stats.possession =
    100 - match.home.stats.possession;

  const homeAttacks = Math.random() < possession;

  const attacking = homeAttacks
    ? match.home : match.away;

  const defending = homeAttacks
    ? match.away : match.home;

  attacking.stats.passes +=
    Math.floor(random(2, 7));

  if (Math.random() < 0.16) {
    simulateAttack(match, attacking, defending);
  }



  if (match.minute >= 90) {
    finishMatch(match);
  }

  return match;
}

module.exports = {
  createMatch,
  tickMatch,
  changeTactic,
  finishMatch, choosePenalty, tickPenalty,
  TACTICS,
  FORMATIONS
};
