const {
  createMatch,
  tickMatch, tickPenalty,
  changeTactic
} = require("./match");

const QUALIFIERS = {
  2: 2,
  3: 2,
  4: 2,
  5: 4,
  6: 4,
  7: 4,
  8: 6,
  9: 6,
  10: 6
};

const MATCH_DURATION = 40000;
const TICK_INTERVAL = MATCH_DURATION / 90;

function createTable(players) {
  return players.map(p => ({
    id: p.id,
    name: p.name,
    played: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    goalsFor: 0,
    goalsAgainst: 0,
    goalDifference: 0,
    points: 0
  }));
}

function sortTable(table) {
  return table.sort((a, b) =>
    b.points - a.points ||
    b.wins - a.wins ||
    b.goalDifference - a.goalDifference ||
    b.goalsFor - a.goalsFor ||
    a.id.localeCompare(b.id)
  );
}

function generateRounds(players) {
  const teams = players.map(p => p.id);

  if (teams.length % 2 !== 0) {
    teams.push(null);
  }

  const rounds = [];

  for (let r = 0; r < teams.length - 1; r++) {
    const games = [];

    for (let i = 0; i < teams.length / 2; i++) {
      const home = teams[i];
      const away = teams[teams.length - 1 - i];

      if (home && away) {
        games.push({ home, away });
      }
    }

    rounds.push(games);

    teams.splice(1, 0, teams.pop());
  }

  return rounds;
}

function createChampionship(players) {
  if (players.length < 2 || players.length > 10) {
    throw new Error("Quantidade inválida de equipes.");
  }

  return {
    phase: "group",
    status: "waiting",
    round: 0,
    teams: players,
    table: createTable(players),
    schedule: generateRounds(players),
    qualifiers: QUALIFIERS[players.length],
    qualified: [],
    matches: [],
    history: [],
    eliminated: [],
    semifinalists: [],
    champion: null,
    runnerUp: null,
    startedAt: null,
    nextRoundAt: null,
    matchDuration: MATCH_DURATION
  };
}

function findTeam(championship, id) {
  return championship.teams.find(p => p.id === id);
}

function startGames(championship, pairs, knockout) {
  championship.matches = pairs.map(pair =>
    createMatch(
      findTeam(championship, pair.home),
      findTeam(championship, pair.away),
      knockout
    )
  );

  championship.status = "playing";
  championship.startedAt = Date.now();
  championship.nextRoundAt = null;
}

function updateTable(championship, match) {
  const home = championship.table.find(
    t => t.id === match.home.id
  );

  const away = championship.table.find(
    t => t.id === match.away.id
  );

  const h = match.home.score;
  const a = match.away.score;

  home.played++;
  away.played++;

  home.goalsFor += h;
  home.goalsAgainst += a;

  away.goalsFor += a;
  away.goalsAgainst += h;

  if (h > a) {
    home.wins++;
    home.points += 3;
    away.losses++;

  } else if (a > h) {
    away.wins++;
    away.points += 3;
    home.losses++;

  } else {
    home.draws++;
    away.draws++;
    home.points++;
    away.points++;
  }

  home.goalDifference =
    home.goalsFor - home.goalsAgainst;

  away.goalDifference =
    away.goalsFor - away.goalsAgainst;

  sortTable(championship.table);
}

function startGroupRound(championship) {
  const pairs =
    championship.schedule[championship.round];

  if (!pairs) {
    return startKnockout(championship);
  }

  startGames(championship, pairs, false);
}

function startKnockout(championship) {
  sortTable(championship.table);

  const qualified = championship.table
    .slice(0, championship.qualifiers)
    .map(t => t.id);

  championship.qualified = qualified;

  championship.eliminated =
    championship.teams
      .filter(t => !qualified.includes(t.id))
      .map(t => t.id);

  if (qualified.length === 2) {
    championship.phase = "final";

    startGames(championship, [{
      home: qualified[0],
      away: qualified[1]
    }], true);

  } else if (qualified.length === 4) {
    championship.phase = "semifinal";

    startGames(championship, [
      {
        home: qualified[0],
        away: qualified[3]
      },
      {
        home: qualified[1],
        away: qualified[2]
      }
    ], true);

  } else if (qualified.length === 6) {
    championship.phase = "quarterfinal";

    championship.semifinalists = [
      qualified[0],
      qualified[1]
    ];

    startGames(championship, [
      {
        home: qualified[2],
        away: qualified[5]
      },
      {
        home: qualified[3],
        away: qualified[4]
      }
    ], true);
  }
}

function recordMatches(championship) {
  championship.matches.forEach(match => {
    championship.history.push({
      phase: championship.phase,
      round: championship.round + 1,
      home: match.home.name,
      away: match.away.name,
      homeId: match.home.id,
      awayId: match.away.id,
      homeScore: match.home.score,
      awayScore: match.away.score,
      winner: match.winner,
      penalties: match.penalties
    });

    if (championship.phase === "group") {
      updateTable(championship, match);

    } else {
      const loser = match.winner === match.home.id
        ? match.away.id
        : match.home.id;

      if (!championship.eliminated.includes(loser)) {
        championship.eliminated.push(loser);
      }
    }
  });
}

function advanceChampionship(championship) {
  if (championship.status === "finished") {
    return;
  }

  if (championship.status === "waiting") {
    if (championship.teams.length === 2) {
      return startKnockout(championship);
    }

    return startGroupRound(championship);
  }

  if (championship.status !== "break") {
    return;
  }

  if (championship.phase === "group") {
    championship.round++;

    return startGroupRound(championship);
  }

  const winners = championship.matches
    .map(match => match.winner);

  if (championship.phase === "quarterfinal") {
    championship.phase = "semifinal";

    return startGames(championship, [
      {
        home: championship.semifinalists[0],
        away: winners[1]
      },
      {
        home: championship.semifinalists[1],
        away: winners[0]
      }
    ], true);
  }

  if (championship.phase === "semifinal") {
    championship.phase = "final";

    return startGames(championship, [{
      home: winners[0],
      away: winners[1]
    }], true);
  }
}

function tickChampionship(championship) {
  if (championship.status === "break") {
    if (Date.now() >= championship.nextRoundAt) {
      advanceChampionship(championship);
    }

    return championship;
  }

  if (championship.status !== "playing") {
    return championship;
  }

  const elapsed = Date.now() -
    championship.startedAt;

  const targetMinute = Math.min(
    90,
    elapsed<18000?Math.floor(elapsed*45/18000):elapsed<22000?45:45+Math.floor((elapsed-22000)*45/18000)
  );

  championship.matches.forEach(match => {
    tickPenalty(match);
    while (
      match.status === "playing" &&
      match.minute < targetMinute
    ) {
      tickMatch(match);
    }
  });

  const finished = championship.matches.every(
    match => match.status === "finished"
  );

  if (!finished) return championship;

  recordMatches(championship);

  if (championship.phase === "final") {
    const final = championship.matches[0];

    championship.champion = findTeam(
      championship, final.winner
    );

    const runnerUpId =
      final.winner === final.home.id
        ? final.away.id
        : final.home.id;

    championship.runnerUp = findTeam(
      championship, runnerUpId
    );

    championship.status = "finished";
    championship.phase = "finished";

  } else {
    championship.status = "break";
    championship.nextRoundAt =
      Date.now() + 10000;
  }

  return championship;
}

function setTeamTactic(
  championship,
  teamId,
  tactic
) {
  if (championship.status !== "playing") {
    return false;
  }

  const match = championship.matches.find(m =>
    m.home.id === teamId ||
    m.away.id === teamId
  );

  if (!match) return false;

  return changeTactic(match, teamId, tactic);
}

module.exports = {
  createChampionship,
  advanceChampionship,
  tickChampionship,
  setTeamTactic,
  MATCH_DURATION,
  TICK_INTERVAL
};
